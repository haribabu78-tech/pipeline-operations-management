import { useEffect, useMemo, useState } from "react";
import { accountingApi } from "../../api/accounting";
import { getPeriodEnd, getPeriodStart, VendorSettlementSummary } from "../../api/accounting-firestore";
import { CompanyInvoice, TransactionRecord, VendorInvoice, VendorLedgerEntry } from "../../api/types";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DataTable } from "../../components/ui/DataTable";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { SummaryCards } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";

export type AccountingView = "ledger" | "invoices" | "settlements" | "reports";

const LOCATION_LABELS: Record<string, string> = { "0": "Vizag", "1": "Kakinada", "2": "Rajahmundry" };

const subnav = [
  { label: "Ledger", to: "/accounting/ledger" },
  { label: "Invoices", to: "/accounting/invoices" },
  { label: "Settlements", to: "/accounting/settlements" },
  { label: "Reports", to: "/accounting/reports" }
];

const titleMap: Record<AccountingView, string> = {
  ledger: "Vendor Ledger",
  invoices: "Weekly Invoices",
  settlements: "Settlements",
  reports: "Accounting Reports"
};

const subtitleMap: Record<AccountingView, string> = {
  ledger: "All vendor credit entries from billing transactions.",
  invoices: "Weekly (Saturday–Friday) invoices per vendor and company totals.",
  settlements: "Aggregate settlement status per vendor.",
  reports: "Revenue split, GST breakdown, and location-wise analytics."
};

const currency = (n: number) => `INR ${Math.round(n).toLocaleString("en-IN")}`;

const fmtDate = (iso: string) => {
  try { return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }); }
  catch { return iso; }
};

const fmtDateShort = (isoDate: string) => {
  try { return new Date(isoDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); }
  catch { return isoDate; }
};

// ─── Status Badge ─────────────────────────────────────────────────────────────
const StatusBadge = ({ status }: { status: "draft" | "locked" }) => (
  <span
    className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
      status === "locked"
        ? "bg-success/15 text-success"
        : "bg-warning/15 text-warning"
    }`}
  >
    {status === "locked" ? "Locked" : "Draft"}
  </span>
);

// ─── Ledger View ──────────────────────────────────────────────────────────────
const LedgerView = ({
  entries,
  loading,
  isVendor
}: {
  entries: VendorLedgerEntry[];
  loading: boolean;
  isVendor: boolean;
}) => {
  const [vendorFilter, setVendorFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("All");
  const [search, setSearch] = useState("");

  const locations = useMemo(() => {
    const locs = Array.from(new Set(entries.map((e) => e.locationId ?? "").filter(Boolean)));
    return ["All", ...locs];
  }, [entries]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (vendorFilter && !e.vendorId.includes(vendorFilter)) return false;
      if (locationFilter !== "All" && e.locationId !== locationFilter) return false;
      if (search && !e.referenceId.toLowerCase().includes(search.toLowerCase()) && !e.invoiceNumber?.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [entries, vendorFilter, locationFilter, search]);

  const totalCredit = filtered.filter((e) => e.type === "credit").reduce((s, e) => s + e.amount, 0);

  return (
    <>
      <SummaryCards
        items={[
          { id: "total-entries", label: "Total Entries", value: String(filtered.length), tone: "info" },
          { id: "total-credit", label: "Total Credits", value: currency(totalCredit), tone: "success" },
        ]}
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <input
          className="ui-field min-h-9 w-56"
          placeholder="Search invoice / ref..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!isVendor && (
          <input
            className="ui-field min-h-9 w-48"
            placeholder="Filter by vendor ID..."
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
          />
        )}
        <select
          className="ui-field min-h-9 w-40"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
        >
          {locations.map((l) => (
            <option key={l} value={l}>{l === "All" ? "All locations" : (LOCATION_LABELS[l] ?? l)}</option>
          ))}
        </select>
      </div>
      <DataTable
        columns={[
          { key: "date", header: "Date", render: (e) => fmtDate(e.date) },
          ...(!isVendor ? [{ key: "vendor", header: "Vendor", render: (e: VendorLedgerEntry) => e.vendorId }] : []),
          { key: "invoice", header: "Invoice", render: (e) => e.invoiceNumber ?? e.referenceId },
          { key: "location", header: "Location", render: (e) => LOCATION_LABELS[e.locationId ?? ""] ?? e.locationId ?? "—" },
          { key: "type", header: "Type", render: (e) => <span className={e.type === "credit" ? "text-success font-semibold" : "text-critical font-semibold"}>{e.type}</span> },
          {
            key: "base",
            header: "Base",
            render: (e) => e.vendorBase !== undefined
              ? <span className="text-sm text-muted">{currency(e.vendorBase)}</span>
              : <span className="text-xs text-muted/50">—</span>
          },
          {
            key: "gst",
            header: "GST",
            render: (e) => e.vendorGst !== undefined
              ? <span className="text-sm text-muted">{currency(e.vendorGst)}</span>
              : <span className="text-xs text-muted/50">—</span>
          },
          { key: "amount", header: "Total", render: (e) => <span className="font-bold text-text">{currency(e.amount)}</span> }
        ]}
        rows={filtered}
        rowKey={(e) => e.id}
        emptyMessage={loading ? "Loading ledger..." : "No ledger entries found."}
      />
    </>
  );
};

// ─── Invoices View ────────────────────────────────────────────────────────────
const InvoicesView = ({
  vendorInvoices,
  companyInvoices,
  loading,
  isOwnerOrAdmin,
  onLockVendor,
  onLockCompany,
  onGenerate,
  generating
}: {
  vendorInvoices: VendorInvoice[];
  companyInvoices: CompanyInvoice[];
  loading: boolean;
  isOwnerOrAdmin: boolean;
  onLockVendor: (id: string) => void;
  onLockCompany: (id: string) => void;
  onGenerate: () => void;
  generating: boolean;
}) => {
  const currentPeriod = getPeriodStart();
  const currentPeriodEnd = getPeriodEnd(currentPeriod);
  const [activeTab, setActiveTab] = useState<"vendor" | "company">("vendor");

  return (
    <>
      <div className="mb-3 flex items-center justify-between flex-wrap gap-2">
        <div className="text-sm text-muted">
          Current week: <strong className="text-text">{fmtDateShort(currentPeriod)} – {fmtDateShort(currentPeriodEnd)}</strong>
        </div>
        {isOwnerOrAdmin && (
          <button
            type="button"
            onClick={onGenerate}
            disabled={generating}
            className="ui-btn ui-btn-primary disabled:opacity-50"
          >
            {generating ? "Generating..." : "Generate This Week's Invoices"}
          </button>
        )}
      </div>

      <div className="mb-4 flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("vendor")}
          className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${activeTab === "vendor" ? "bg-accent text-white" : "border border-border text-muted hover:text-text"}`}
        >
          Vendor Invoices
        </button>
        {isOwnerOrAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab("company")}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${activeTab === "company" ? "bg-accent text-white" : "border border-border text-muted hover:text-text"}`}
          >
            Company Invoices
          </button>
        )}
      </div>

      {activeTab === "vendor" && (
        <DataTable
          columns={[
            { key: "period", header: "Period", render: (inv) => `${fmtDateShort(inv.periodStart)} – ${fmtDateShort(inv.periodEnd)}` },
            { key: "vendor", header: "Vendor", render: (inv) => inv.vendorName ?? inv.vendorId },
            { key: "txns", header: "Txns", render: (inv) => inv.transactionCount },
            { key: "base", header: "Base", render: (inv) => <span className="text-sm text-muted">{currency(inv.totalBase)}</span> },
            { key: "gst", header: "GST", render: (inv) => <span className="text-sm text-muted">{currency(inv.totalGst)}</span> },
            { key: "amount", header: "Total", render: (inv) => <span className="font-bold text-text">{currency(inv.totalAmount)}</span> },
            { key: "status", header: "Status", render: (inv) => <StatusBadge status={inv.status} /> },
            {
              key: "actions",
              header: "Actions",
              render: (inv) =>
                isOwnerOrAdmin && inv.status === "draft" ? (
                  <button
                    type="button"
                    onClick={() => onLockVendor(inv.id)}
                    className="rounded-md border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-success hover:bg-success/20"
                  >
                    Lock Invoice
                  </button>
                ) : (
                  <span className="text-xs text-muted">{inv.status === "locked" ? "Locked" : "—"}</span>
                )
            }
          ]}
          rows={vendorInvoices}
          rowKey={(inv) => inv.id}
          emptyMessage={loading ? "Loading invoices..." : "No vendor invoices yet. Generate weekly invoices to create them."}
        />
      )}

      {activeTab === "company" && isOwnerOrAdmin && (
        <DataTable
          columns={[
            { key: "period", header: "Period", render: (inv) => `${fmtDateShort(inv.periodStart)} – ${fmtDateShort(inv.periodEnd)}` },
            { key: "txns", header: "Txns", render: (inv) => inv.transactionCount },
            {
              key: "owned",
              header: "Company Owned",
              render: (inv) => (
                <div className="space-y-0.5">
                  <div className="font-semibold text-text text-sm">{currency(inv.companyOwnedTotal)}</div>
                  <div className="text-xs text-muted">Base {currency(inv.companyOwnedBase)} + GST {currency(inv.companyOwnedGst)}</div>
                </div>
              )
            },
            {
              key: "share",
              header: "Company Share (Vendor Games)",
              render: (inv) => (
                <div className="space-y-0.5">
                  <div className="font-semibold text-text text-sm">{currency(inv.companyShareTotal)}</div>
                  <div className="text-xs text-muted">Base {currency(inv.companyShareBase)} + GST {currency(inv.companyShareGst)}</div>
                </div>
              )
            },
            { key: "amount", header: "Grand Total", render: (inv) => <span className="font-bold text-text">{currency(inv.totalAmount)}</span> },
            { key: "status", header: "Status", render: (inv) => <StatusBadge status={inv.status} /> },
            {
              key: "actions",
              header: "Actions",
              render: (inv) =>
                inv.status === "draft" ? (
                  <button
                    type="button"
                    onClick={() => onLockCompany(inv.id)}
                    className="rounded-md border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold text-success hover:bg-success/20"
                  >
                    Lock Invoice
                  </button>
                ) : (
                  <span className="text-xs text-muted">Locked</span>
                )
            }
          ]}
          rows={companyInvoices}
          rowKey={(inv) => inv.id}
          emptyMessage={loading ? "Loading company invoices..." : "No company invoices yet."}
        />
      )}
    </>
  );
};

// ─── Settlements View ─────────────────────────────────────────────────────────
const SettlementsView = ({
  settlements,
  loading
}: {
  settlements: VendorSettlementSummary[];
  loading: boolean;
}) => {
  const totalEarned = settlements.reduce((s, v) => s + v.totalEarned, 0);
  const totalPending = settlements.filter((v) => v.pendingInvoices > 0).length;

  return (
    <>
      <SummaryCards
        items={[
          { id: "vendors", label: "Active Vendors", value: String(settlements.length), tone: "info" },
          { id: "earned", label: "Total Vendor Payable", value: currency(totalEarned), tone: "success" },
          { id: "pending", label: "Vendors with Pending Invoices", value: String(totalPending), tone: "warning" }
        ]}
      />
      <DataTable
        columns={[
          { key: "vendor", header: "Vendor", render: (v) => v.vendorName ?? v.vendorId },
          { key: "txns", header: "Transactions", render: (v) => v.totalTransactions },
          { key: "base", header: "Total Base", render: (v) => <span className="text-sm text-muted">{currency(v.totalBase)}</span> },
          { key: "gst", header: "Total GST", render: (v) => <span className="text-sm text-muted">{currency(v.totalGst)}</span> },
          { key: "earned", header: "Total Payable", render: (v) => <span className="font-bold text-text">{currency(v.totalEarned)}</span> },
          { key: "pending", header: "Pending Invoices", render: (v) => v.pendingInvoices > 0 ? <span className="text-warning font-semibold">{v.pendingInvoices}</span> : "0" },
          { key: "locked", header: "Settled", render: (v) => <span className="text-success">{v.lockedInvoices}</span> }
        ]}
        rows={settlements}
        rowKey={(v) => v.vendorId}
        emptyMessage={loading ? "Loading settlements..." : "No vendor data available."}
      />
    </>
  );
};

// ─── Reports View ─────────────────────────────────────────────────────────────
const ReportsView = ({
  transactions,
  loading,
  isVendor
}: {
  transactions: TransactionRecord[];
  loading: boolean;
  isVendor: boolean;
}) => {
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [locationFilter, setLocationFilter] = useState("All");

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      if (t.transactionDate < `${fromDate}T00:00:00.000Z`) return false;
      if (t.transactionDate > `${toDate}T23:59:59.999Z`) return false;
      if (locationFilter !== "All" && (t.locationId ?? "") !== locationFilter) return false;
      return true;
    });
  }, [transactions, fromDate, toDate, locationFilter]);

  const totalRevenue = filtered.reduce((s, t) => s + t.totalAmount, 0);
  const totalBase = filtered.reduce((s, t) => s + (t.baseAmount ?? 0), 0);
  const totalGst = filtered.reduce((s, t) => s + (t.gstAmount ?? 0), 0);
  const totalVendorBase = filtered.reduce((s, t) => s + (t.vendorBase ?? 0), 0);
  const totalVendorGst = filtered.reduce((s, t) => s + (t.vendorGst ?? 0), 0);
  const totalVendor = filtered.reduce((s, t) => s + (t.vendorTotal ?? 0), 0);
  const totalCompanyBase = filtered.reduce((s, t) => s + (t.companyBase ?? 0), 0);
  const totalCompanyGst = filtered.reduce((s, t) => s + (t.companyGst ?? 0), 0);
  const totalCompany = filtered.reduce((s, t) => s + (t.companyTotal ?? t.totalAmount), 0);
  const refundTotal = filtered.reduce((s, t) => s + (t.refundAmount ?? 0), 0);

  const byLocation = useMemo(() => {
    const map: Record<string, number> = {};
    filtered.forEach((t) => {
      const loc = LOCATION_LABELS[t.locationId ?? ""] ?? t.locationId ?? "Unknown";
      map[loc] = (map[loc] ?? 0) + t.totalAmount;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  const byPayment = useMemo(() => {
    const map: Record<string, number> = {};
    filtered.forEach((t) => {
      map[t.paymentMethod] = (map[t.paymentMethod] ?? 0) + t.totalAmount;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2 items-center">
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted">From</label>
          <input type="date" className="ui-field min-h-9" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted">To</label>
          <input type="date" className="ui-field min-h-9" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted">Location</label>
          <select className="ui-field min-h-9" value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
            <option value="All">All Locations</option>
            <option value="0">Vizag</option>
            <option value="1">Kakinada</option>
            <option value="2">Rajahmundry</option>
          </select>
        </div>
        <span className="text-xs text-muted">{filtered.length} transactions</span>
      </div>

      <SummaryCards
        items={[
          { id: "revenue", label: "Gross Revenue", value: currency(totalRevenue), tone: "info" },
          { id: "base", label: "Base Amount", value: currency(totalBase), tone: "muted" },
          { id: "gst", label: "GST Collected", value: currency(totalGst), tone: "muted" },
          ...(!isVendor ? [
            { id: "vendor", label: "Vendor Payable", value: currency(totalVendor), tone: "warning" as const },
            { id: "company", label: "Company Earnings", value: currency(totalCompany), tone: "success" as const }
          ] : [
            { id: "earned-base", label: "Your Base", value: currency(totalVendorBase), tone: "muted" as const },
            { id: "earned-gst", label: "Your GST Share", value: currency(totalVendorGst), tone: "muted" as const },
            { id: "earned", label: "Your Total Earnings", value: currency(totalVendor), tone: "success" as const }
          ]),
          { id: "refund", label: "Refunds Issued", value: currency(refundTotal), tone: "warning" as const }
        ]}
      />

      {!isVendor && (
        <div className="mt-4 rounded-lg border border-border bg-surface p-4">
          <h4 className="mb-3 text-sm font-semibold text-text">Revenue Split Breakdown</h4>
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm md:grid-cols-4">
            <div>
              <p className="text-xs text-muted">Vendor Base</p>
              <p className="font-semibold text-text">{currency(totalVendorBase)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Vendor GST</p>
              <p className="font-semibold text-text">{currency(totalVendorGst)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Vendor Total</p>
              <p className="font-bold text-warning">{currency(totalVendor)}</p>
            </div>
            <div className="md:col-span-1" />
            <div>
              <p className="text-xs text-muted">Company Base</p>
              <p className="font-semibold text-text">{currency(totalCompanyBase)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Company GST</p>
              <p className="font-semibold text-text">{currency(totalCompanyGst)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Company Total</p>
              <p className="font-bold text-success">{currency(totalCompany)}</p>
            </div>
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <DetailPanel title="Revenue by Location">
          {loading ? (
            <p className="text-sm text-muted">Loading...</p>
          ) : byLocation.length === 0 ? (
            <p className="text-sm text-muted">No data.</p>
          ) : (
            <div className="space-y-2">
              {byLocation.map(([loc, amt]) => (
                <div key={loc} className="flex items-center gap-2">
                  <span className="flex-1 text-sm text-text">{loc}</span>
                  <span className="text-sm font-bold text-text">{currency(amt)}</span>
                  <div className="h-2 w-24 rounded-full bg-border overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${Math.round((amt / totalRevenue) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </DetailPanel>

        <DetailPanel title="Revenue by Payment Method">
          {loading ? (
            <p className="text-sm text-muted">Loading...</p>
          ) : byPayment.length === 0 ? (
            <p className="text-sm text-muted">No data.</p>
          ) : (
            <div className="space-y-2">
              {byPayment.map(([method, amt]) => (
                <div key={method} className="flex items-center gap-2">
                  <span className="flex-1 text-sm text-text">{method}</span>
                  <span className="text-sm font-bold text-text">{currency(amt)}</span>
                  <div className="h-2 w-24 rounded-full bg-border overflow-hidden">
                    <div
                      className="h-full rounded-full bg-success"
                      style={{ width: `${Math.round((amt / totalRevenue) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </DetailPanel>
      </div>
    </>
  );
};

// ─── Main Module ───────────────────────────────────────────────────────────────
const AccountingModule = ({ view }: { view: AccountingView }) => {
  const { session } = useAuth();
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [ledgerEntries, setLedgerEntries] = useState<VendorLedgerEntry[]>([]);
  const [vendorInvoices, setVendorInvoices] = useState<VendorInvoice[]>([]);
  const [companyInvoices, setCompanyInvoices] = useState<CompanyInvoice[]>([]);
  const [settlements, setSettlements] = useState<VendorSettlementSummary[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);

  const isOwnerOrAdmin = session?.user.role === "Owner" || session?.user.role === "Admin";
  const isVendor = session?.user.role === "ThirdParty";
  const vendorId = isVendor ? session?.user.id : undefined;

  const allowedSubnav = useMemo(() => {
    if (isOwnerOrAdmin) return subnav;
    // Vendors see ledger, invoices, reports — not settlements
    return subnav.filter((s) => s.label !== "Settlements");
  }, [isOwnerOrAdmin]);

  const loadData = async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      if (view === "ledger") {
        const entries = await accountingApi.listLedger(vendorId);
        setLedgerEntries(entries);
      } else if (view === "invoices") {
        const [vi, ci] = await Promise.all([
          accountingApi.listVendorInvoices(vendorId),
          isOwnerOrAdmin ? accountingApi.listCompanyInvoices() : Promise.resolve([] as CompanyInvoice[])
        ]);
        setVendorInvoices(vi);
        setCompanyInvoices(ci);
      } else if (view === "settlements" && isOwnerOrAdmin) {
        const s = await accountingApi.getSettlements();
        setSettlements(s);
      } else if (view === "reports") {
        const t = await accountingApi.listTransactions(vendorId);
        setTransactions(t);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load accounting data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, session?.user.id]);

  const onGenerate = async () => {
    setGenerating(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await accountingApi.generateWeeklyInvoices();
      setSuccess(`Generated ${result.vendorInvoices.length} vendor invoice(s) for this week.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate invoices.");
    } finally {
      setGenerating(false);
    }
  };

  const onLockVendor = async (invoiceId: string) => {
    try {
      await accountingApi.lockVendorInvoice(invoiceId);
      setSuccess("Vendor invoice locked.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to lock invoice.");
    }
  };

  const onLockCompany = async (invoiceId: string) => {
    try {
      await accountingApi.lockCompanyInvoice(invoiceId);
      setSuccess("Company invoice locked.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to lock invoice.");
    }
  };

  if (!session) return null;
  if (!isOwnerOrAdmin && !isVendor) {
    return (
      <ModulePageLayout moduleTab="Accounting" title="Accounting" subtitle="" breadcrumbs={["Pipeline", "Accounting"]}>
        <p className="text-sm text-muted">You do not have access to the Accounting module.</p>
      </ModulePageLayout>
    );
  }

  return (
    <ModulePageLayout
      moduleTab="Accounting"
      title={titleMap[view]}
      subtitle={subtitleMap[view]}
      breadcrumbs={["Pipeline", "Accounting", titleMap[view]]}
      subnav={allowedSubnav}
    >
      {error ? (
        <p className="mb-3 rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p>
      ) : null}
      {success ? (
        <p className="mb-3 rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">{success}</p>
      ) : null}

      {view === "ledger" && (
        <LedgerView entries={ledgerEntries} loading={loading} isVendor={isVendor} />
      )}

      {view === "invoices" && (
        <InvoicesView
          vendorInvoices={vendorInvoices}
          companyInvoices={companyInvoices}
          loading={loading}
          isOwnerOrAdmin={isOwnerOrAdmin}
          onLockVendor={onLockVendor}
          onLockCompany={onLockCompany}
          onGenerate={onGenerate}
          generating={generating}
        />
      )}

      {view === "settlements" && isOwnerOrAdmin && (
        <SettlementsView settlements={settlements} loading={loading} />
      )}

      {view === "reports" && (
        <ReportsView transactions={transactions} loading={loading} isVendor={isVendor} />
      )}
    </ModulePageLayout>
  );
};

export default AccountingModule;
