import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { listBranchActivityCatalog } from "../../api/activity-catalog-firestore";
import { billingApi } from "../../api/billing";
import { ActivityCatalogRecord, HelicopterActivityRecord, HelicopterPaymentRecord, TransactionRecord } from "../../api/types";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DataTable } from "../../components/ui/DataTable";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { FilterBar, FilterField } from "../../components/ui/FilterBar";
import { SummaryCards } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";

export type BillingView = "pos" | "transactions" | "invoice" | "refunds" | "revenue" | "helicopter";

const LOCATION_LABELS: Record<string, string> = { "0": "Vizag", "1": "Kakinada", "2": "Rajahmundry" };
const LOCATION_KEYS = ["0", "1", "2"];

const subnav = [
  { label: "POS", to: "/billing/pos" },
  { label: "Transactions", to: "/billing/transactions" },
  { label: "Refunds", to: "/billing/refunds" },
  { label: "Revenue", to: "/billing/revenue" },
  { label: "Helicopter", to: "/billing/helicopter" }
];

const titleMap: Record<BillingView, string> = {
  pos: "POS — Point of Sale",
  transactions: "Transactions",
  invoice: "Invoice Detail",
  refunds: "Refund Processing",
  revenue: "Revenue Analytics",
  helicopter: "Helicopter Bookings"
};

const subtitleMap: Record<BillingView, string> = {
  pos: "Select activities, build a cart, and process payments in seconds.",
  transactions: "Review transaction history and payment mix.",
  invoice: "Inspect full invoice details.",
  refunds: "Issue partial or full refunds with reason tracking.",
  revenue: "Daily revenue and method-wise breakdown.",
  helicopter: "Send helicopter payment links and manage activity catalog."
};

const currency = (amount: number) => `INR ${Math.round(amount).toLocaleString("en-IN")}`;

// ─── Cart Types ────────────────────────────────────────────────────────────────
interface CartItem {
  key: string;
  activityId: string;
  itemName: string;
  unitPrice: number;
  quantity: number;
  gameId?: string;
  subGameId?: string;
  variantId?: string;
  vendorId?: string;
}

// ─── POS Panel ────────────────────────────────────────────────────────────────
const GST_PERCENT = 18;

const POSPanel = ({ token, onSuccess }: { token: string; onSuccess: () => void }) => {
  const [locationKey, setLocationKey] = useState("0");
  const [activities, setActivities] = useState<ActivityCatalogRecord[]>([]);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "Card" | "UPI" | "Online">("UPI");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("All");

  useEffect(() => {
    setLoadingActivities(true);
    listBranchActivityCatalog(locationKey)
      .then((data) => setActivities(data.filter((a) => a.status === "Active")))
      .catch(() => setActivities([]))
      .finally(() => setLoadingActivities(false));
  }, [locationKey]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(activities.map((a) => a.category)));
    return ["All", ...cats];
  }, [activities]);

  const filteredActivities = useMemo(() => {
    const q = search.toLowerCase();
    return activities.filter((a) => {
      const matchesSearch = !q || a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
      const matchesCategory = categoryFilter === "All" || a.category === categoryFilter;
      return matchesSearch && matchesCategory;
    });
  }, [activities, search, categoryFilter]);

  const addToCart = (activity: ActivityCatalogRecord) => {
    const price = activity.branchPrices[locationKey] ?? activity.branchPrices[Object.keys(activity.branchPrices)[0]] ?? 0;
    const key = `${activity.id}-${locationKey}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) => c.key === key ? { ...c, quantity: c.quantity + 1 } : c);
      }
      return [...prev, {
        key,
        activityId: activity.id,
        itemName: activity.name,
        unitPrice: price,
        quantity: 1,
        gameId: activity.gameId,
        subGameId: activity.subGameId,
        variantId: activity.variantId,
        vendorId: activity.vendorId   // derived from game.metadata.vendorId (read-only)
      }];
    });
  };

  const updateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => c.key === key ? { ...c, quantity: Math.max(1, c.quantity + delta) } : c)
    );
  };

  const removeFromCart = (key: string) => setCart((prev) => prev.filter((c) => c.key !== key));

  const clearCart = () => setCart([]);

  const subtotal = cart.reduce((sum, c) => sum + c.unitPrice * c.quantity, 0);
  const baseAmount = Math.max(0, subtotal - discount);
  const gstAmount = Math.round((baseAmount * GST_PERCENT) / 100);
  const total = baseAmount + gstAmount;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) { setSubmitError("Cart is empty."); return; }
    if (!customerName.trim()) { setSubmitError("Customer name is required."); return; }
    if (!customerPhone.trim()) { setSubmitError("Customer phone is required."); return; }

    // Guard: if any cart item came from a vendor-game activity but is missing its vendorId,
    // the billing split would silently fall through to company. Block and ask to reload.
    for (const cartItem of cart) {
      const catalogEntry = activities.find((a) => a.id === cartItem.activityId);
      if (catalogEntry?.vendorId && !cartItem.vendorId) {
        setSubmitError(
          `"${cartItem.itemName}" is a vendor game but is missing vendor data. ` +
          `Please reload the page and try again.`
        );
        return;
      }
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      const primaryItem = cart[0];
      const result = await billingApi.createTransaction(token, {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        items: cart.map((c) => ({
          itemName: c.itemName,
          quantity: c.quantity,
          unitPrice: c.unitPrice,
          gameId: c.gameId,
          subGameId: c.subGameId,
          variantId: c.variantId,
          vendorId: c.vendorId
        })),
        discount,
        gstPercent: GST_PERCENT,
        paymentMethod,
        locationId: locationKey,
        gameId: primaryItem.gameId,
        subGameId: primaryItem.subGameId,
        variantId: primaryItem.variantId,
        vendorId: primaryItem.vendorId
      });
      setSubmitSuccess(`Invoice ${result.transaction.invoiceNumber} — ${currency(result.transaction.totalAmount)}`);
      setCart([]);
      setCustomerName("");
      setCustomerPhone("");
      setDiscount(0);
      onSuccess();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create transaction.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 xl:flex-row">
      {/* ── LEFT: Activity Picker ── */}
      <div className="flex flex-col gap-3 xl:w-[55%]">
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex gap-1">
              {LOCATION_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLocationKey(key)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                    locationKey === key
                      ? "bg-accent text-white"
                      : "border border-border bg-panel text-muted hover:text-text"
                  }`}
                >
                  {LOCATION_LABELS[key]}
                </button>
              ))}
            </div>
            <input
              className="ui-field min-h-9 flex-1"
              placeholder="Search activities..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="mb-3 flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? "bg-accent/20 text-accent"
                    : "border border-border text-muted hover:text-text"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {loadingActivities ? (
            <p className="text-sm text-muted">Loading activities...</p>
          ) : filteredActivities.length === 0 ? (
            <p className="text-sm text-muted">No activities found.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filteredActivities.map((activity) => {
                const price = activity.branchPrices[locationKey] ?? 0;
                return (
                  <button
                    key={activity.id}
                    type="button"
                    onClick={() => addToCart(activity)}
                    className="flex items-center justify-between rounded-lg border border-border bg-panel px-3 py-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent/5"
                  >
                    <div>
                      <p className="text-sm font-semibold text-text">{activity.name}</p>
                      <p className="text-xs text-muted">{activity.category}{activity.subcategory ? ` · ${activity.subcategory}` : ""}</p>
                    </div>
                    <span className="ml-2 shrink-0 rounded-md bg-accent/10 px-2 py-0.5 text-xs font-bold text-accent">
                      {currency(price)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── RIGHT: Cart + Checkout ── */}
      <div className="flex flex-col gap-3 xl:w-[45%]">
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          {/* Cart */}
          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold uppercase tracking-wide text-text">Cart</h3>
              {cart.length > 0 && (
                <button type="button" onClick={clearCart} className="text-xs text-critical hover:underline">
                  Clear all
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted">Select activities from the left to add them here.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {cart.map((item) => (
                  <div key={item.key} className="flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2">
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-medium text-text">{item.itemName}</p>
                      <p className="text-xs text-muted">{currency(item.unitPrice)} each</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateQty(item.key, -1)}
                        className="flex h-6 w-6 items-center justify-center rounded border border-border text-sm text-muted hover:text-text"
                      >
                        -
                      </button>
                      <span className="w-6 text-center text-sm font-semibold text-text">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.key, 1)}
                        className="flex h-6 w-6 items-center justify-center rounded border border-border text-sm text-muted hover:text-text"
                      >
                        +
                      </button>
                    </div>
                    <span className="w-20 text-right text-sm font-semibold text-text">{currency(item.unitPrice * item.quantity)}</span>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item.key)}
                      className="ml-1 text-xs text-critical hover:underline"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Totals */}
            <div className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span>{currency(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-muted">
                <span>Discount</span>
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  value={discount}
                  onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))}
                  className="ui-field h-7 w-24 text-right text-sm"
                />
              </div>
              <div className="flex justify-between text-muted">
                <span>GST ({GST_PERCENT}%)</span>
                <span>{currency(gstAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-text">
                <span>Total</span>
                <span>{currency(total)}</span>
              </div>
            </div>
          </div>

          {/* Customer + Payment */}
          <div className="rounded-xl border border-border bg-surface p-4">
            <h3 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-text">Customer & Payment</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                className="ui-field min-h-10"
                placeholder="Customer name *"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />
              <input
                className="ui-field min-h-10"
                placeholder="Phone number *"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                required
              />
              <select
                className="ui-field min-h-10 sm:col-span-2"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as "Cash" | "Card" | "UPI" | "Online")}
              >
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="UPI">UPI</option>
                <option value="Online">Online</option>
              </select>
            </div>
          </div>

          {submitError && (
            <p className="rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{submitError}</p>
          )}
          {submitSuccess && (
            <p className="rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">
              Invoice created: {submitSuccess}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || cart.length === 0}
            className="ui-btn ui-btn-primary disabled:opacity-50"
          >
            {submitting ? "Processing..." : `Charge ${currency(total)}`}
          </button>
        </form>
      </div>
    </div>
  );
};

// ─── Main Module ───────────────────────────────────────────────────────────────
const BillingModule = ({ view }: { view: BillingView }) => {
  const { session } = useAuth();
  const { invoiceNumber } = useParams<{ invoiceNumber: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<TransactionRecord | null>(null);
  const [heliActivities, setHeliActivities] = useState<HelicopterActivityRecord[]>([]);
  const [heliPayments, setHeliPayments] = useState<HelicopterPaymentRecord[]>([]);
  const [revenueSummary, setRevenueSummary] = useState<{
    totalRevenue: number;
    totalTransactions: number;
    averageTransactionValue: number;
    paymentMethodBreakdown: Record<string, number>;
    refundsCount: number;
    refundsValue: number;
  } | null>(null);
  const [locationFilter, setLocationFilter] = useState("All");

  const token = session?.token ?? "";
  const canMutate = session ? ["Cashier", "Admin", "Owner"].includes(session.user.role) : false;
  const canViewHelicopter = session ? ["Owner", "Admin", "Developer", "Backend"].includes(session.user.role) : false;
  const canMutateHelicopter = session ? ["Owner", "Admin"].includes(session.user.role) : false;

  const loadTransactions = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const result = await billingApi.listTransactions(token);
      setTransactions(result.transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load transactions.");
    } finally {
      setLoading(false);
    }
  };

  const loadHelicopter = async () => {
    if (!token) return;
    const [activityResult, paymentResult] = await Promise.all([
      billingApi.listHelicopterActivities(token, canMutateHelicopter),
      billingApi.listHelicopterPayments(token, { limit: 100 })
    ]);
    setHeliActivities(activityResult.activities);
    setHeliPayments(paymentResult.payments);
  };

  useEffect(() => {
    if (!token) return;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        if (view === "invoice" && invoiceNumber) {
          const result = await billingApi.getInvoice(token, invoiceNumber);
          setSelectedInvoice(result.invoice);
          return;
        }
        if (view === "revenue") {
          const result = await billingApi.revenueSummary(token, {
            from: searchParams.get("from") || undefined,
            to: searchParams.get("to") || undefined
          });
          setRevenueSummary(result.summary);
          return;
        }
        if (view === "helicopter") {
          await loadHelicopter();
          return;
        }
        await loadTransactions();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load billing data.");
      } finally {
        setLoading(false);
      }
    };
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, view, invoiceNumber, searchParams.get("from"), searchParams.get("to")]);

  const filteredTransactions = useMemo(() => {
    if (locationFilter === "All") return transactions;
    return transactions.filter((t) => t.locationId === locationFilter);
  }, [transactions, locationFilter]);

  const todaySummary = useMemo(() => {
    const todayDate = new Date().toDateString();
    const todayTransactions = filteredTransactions.filter((item) => new Date(item.transactionDate).toDateString() === todayDate);
    const total = todayTransactions.reduce((sum, item) => sum + item.totalAmount, 0);
    const refunds = todayTransactions.filter((item) => item.refundStatus !== "None").length;
    return { count: todayTransactions.length, total, refunds };
  }, [filteredTransactions]);

  const onRefund = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = {
      transactionId: String(formData.get("transactionId") ?? ""),
      refundAmount: Number(formData.get("refundAmount") ?? 0),
      reason: String(formData.get("reason") ?? "")
    };
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await billingApi.refund(token, payload);
      setSuccess("Refund processed.");
      await loadTransactions();
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process refund.");
    } finally {
      setLoading(false);
    }
  };

  const onSendHelicopterPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = {
      customerName: String(formData.get("customerName") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      activityId: String(formData.get("activityId") ?? ""),
      discountPercentage: Number(formData.get("discountPercentage") ?? 0)
    };
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await billingApi.sendHelicopterPayment(token, payload);
      setSuccess("Helicopter payment link sent.");
      await loadHelicopter();
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send helicopter payment.");
    } finally {
      setLoading(false);
    }
  };

  const onCreateHelicopterActivity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = {
      name: String(formData.get("name") ?? ""),
      amount: Number(formData.get("amount") ?? 0),
      status: String(formData.get("status") ?? "Active") as "Active" | "Inactive"
    };
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await billingApi.createHelicopterActivity(token, payload);
      setSuccess("Helicopter activity created.");
      await loadHelicopter();
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create activity.");
    } finally {
      setLoading(false);
    }
  };

  const onToggleHelicopterActivityStatus = async (activity: HelicopterActivityRecord) => {
    if (!token) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await billingApi.updateHelicopterActivity(token, activity.id, {
        status: activity.status === "Active" ? "Inactive" : "Active"
      });
      setSuccess("Activity status updated.");
      await loadHelicopter();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update activity.");
    } finally {
      setLoading(false);
    }
  };

  if (!session || !token) {
    return null;
  }
  if (!canMutate && (view === "pos" || view === "refunds")) {
    return <Navigate replace to="/billing/transactions" />;
  }
  if (!canViewHelicopter && view === "helicopter") {
    return <Navigate replace to="/billing/transactions" />;
  }

  const roleSubnav = canViewHelicopter ? subnav : subnav.filter((item) => item.to !== "/billing/helicopter");

  return (
    <ModulePageLayout
      moduleTab="Billing"
      title={titleMap[view]}
      subtitle={subtitleMap[view]}
      breadcrumbs={["Pipeline", "Billing", titleMap[view]]}
      subnav={roleSubnav}
    >
      {error ? <p className="mb-3 rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p> : null}
      {success ? <p className="mb-3 rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-sm text-success">{success}</p> : null}

      {view !== "invoice" && view !== "pos" ? (
        <SummaryCards
          items={[
            { id: "count", label: "Transactions Today", value: String(todaySummary.count), tone: "info" },
            { id: "total", label: "Revenue Today", value: currency(todaySummary.total), tone: "success" },
            { id: "refunds", label: "Refunds Today", value: String(todaySummary.refunds), tone: "warning" },
            {
              id: "average",
              label: "Average Invoice",
              value: currency(todaySummary.count > 0 ? todaySummary.total / todaySummary.count : 0),
              tone: "muted"
            }
          ]}
        />
      ) : null}

      {view === "pos" ? (
        <POSPanel token={token} onSuccess={() => void loadTransactions()} />
      ) : null}

      {(view === "transactions" || view === "refunds") ? (
        <>
          <FilterBar>
            <FilterField label="Location">
              <select
                className="ui-field min-h-10"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
              >
                <option value="All">All Locations</option>
                {LOCATION_KEYS.map((key) => (
                  <option key={key} value={key}>{LOCATION_LABELS[key]}</option>
                ))}
              </select>
            </FilterField>
          </FilterBar>
          <DataTable
            columns={[
              { key: "invoice", header: "Invoice", render: (item) => item.invoiceNumber },
              { key: "customer", header: "Customer", render: (item) => item.customerName ?? "—" },
              { key: "location", header: "Location", render: (item) => LOCATION_LABELS[item.locationId ?? ""] ?? "Unknown" },
              { key: "amount", header: "Total", render: (item) => currency(item.totalAmount) },
              { key: "payment", header: "Payment", render: (item) => item.paymentMethod },
              { key: "refund", header: "Refund", render: (item) => item.refundStatus },
              {
                key: "actions",
                header: "Actions",
                render: (item) => (
                  <Link to={`/billing/invoices/${item.invoiceNumber}`} className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-xs">
                    View Invoice
                  </Link>
                )
              }
            ]}
            rows={filteredTransactions}
            rowKey={(item) => item.id}
            emptyMessage={loading ? "Loading transactions..." : "No transactions yet."}
          />
        </>
      ) : null}

      {view === "refunds" ? (
        <div className="mt-4 rounded-xl border border-border bg-surface p-4">
          <h3 className="font-display text-2xl uppercase tracking-[0.04em] text-text">Process Refund</h3>
          <form className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3" onSubmit={onRefund}>
            <select className="ui-field min-h-10" name="transactionId" required>
              <option value="">Select transaction</option>
              {transactions.map((transaction) => (
                <option key={transaction.id} value={transaction.id}>
                  {transaction.invoiceNumber} - {currency(transaction.totalAmount)}
                </option>
              ))}
            </select>
            <input className="ui-field min-h-10" type="number" name="refundAmount" min={1} placeholder="Refund amount" required />
            <input className="ui-field min-h-10" name="reason" placeholder="Reason" required />
            <button type="submit" className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-1.5 text-sm font-semibold text-warning">
              Submit Refund
            </button>
          </form>
        </div>
      ) : null}

      {view === "invoice" ? (
        <DetailPanel title={`Invoice ${selectedInvoice?.invoiceNumber ?? invoiceNumber ?? ""}`}>
          {selectedInvoice ? (
            <div className="grid grid-cols-1 gap-2 text-sm">
              <div className="rounded-lg border border-border bg-panel px-3 py-2 space-y-1">
                <p className="font-semibold text-text">Customer: {selectedInvoice.customerName ?? "—"} {selectedInvoice.customerPhone ? `(${selectedInvoice.customerPhone})` : ""}</p>
                <p>Date: {new Date(selectedInvoice.transactionDate).toLocaleString()}</p>
                <p>Payment: {selectedInvoice.paymentMethod}</p>
                <p>Base Amount: {currency(selectedInvoice.baseAmount ?? selectedInvoice.subtotal ?? 0)}</p>
                {selectedInvoice.discount ? <p>Discount: -{currency(selectedInvoice.discount)}</p> : null}
                {selectedInvoice.gstAmount ? <p>GST ({selectedInvoice.gstPercent ?? 18}%): {currency(selectedInvoice.gstAmount)}</p> : null}
                <p className="font-bold text-text">Total: {currency(selectedInvoice.totalAmount)}</p>
                {selectedInvoice.refundStatus !== "None" ? (
                  <p className="text-warning">Refund: {selectedInvoice.refundStatus} — {currency(selectedInvoice.refundAmount ?? 0)}</p>
                ) : null}
              </div>
              {selectedInvoice.items && selectedInvoice.items.length > 0 ? (
                <div className="rounded-lg border border-border bg-panel px-3 py-2">
                  <p className="mb-1 font-semibold text-text">Items</p>
                  {selectedInvoice.items.map((item, i) => (
                    <div key={i} className="flex justify-between text-muted">
                      <span>{item.itemName} × {item.quantity}</span>
                      <span>{currency(item.unitPrice * item.quantity)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {(() => {
                const hasItemSplits = selectedInvoice.items && selectedInvoice.items.length > 0 && selectedInvoice.items[0].vendorBase !== undefined;
                if (hasItemSplits) {
                  // New format: group items by vendorId
                  const vendorGroups = new Map<string, NonNullable<typeof selectedInvoice.items>>();
                  const companyItems: NonNullable<typeof selectedInvoice.items> = [];
                  for (const item of selectedInvoice.items!) {
                    if (item.vendorId) {
                      const g = vendorGroups.get(item.vendorId) ?? [];
                      g.push(item);
                      vendorGroups.set(item.vendorId, g);
                    } else {
                      companyItems.push(item);
                    }
                  }
                  return (
                    <div className="rounded-lg border border-border bg-panel px-3 py-2 text-xs text-muted space-y-2">
                      <p className="font-semibold text-sm text-text">Revenue Split (Item-Level)</p>
                      {[...vendorGroups.entries()].map(([vid, items]) => {
                        const vBase       = items.reduce((s, i) => s + (i.vendorBase  ?? 0), 0);
                        const vGst        = items.reduce((s, i) => s + (i.vendorGst   ?? 0), 0);
                        const vTotal      = items.reduce((s, i) => s + (i.vendorTotal ?? 0), 0);
                        const cShareBase  = items.reduce((s, i) => s + (i.companyBase  ?? 0), 0);
                        const cShareGst   = items.reduce((s, i) => s + (i.companyGst   ?? 0), 0);
                        const cShareTotal = items.reduce((s, i) => s + (i.companyTotal ?? 0), 0);
                        return (
                          <div key={vid} className="rounded border border-border/50 px-2 py-1.5 space-y-0.5">
                            <p className="font-semibold text-text">Vendor: {vid} ({items[0]?.vendorSharePercent ?? "—"}% share)</p>
                            <p>Vendor — Base: {currency(vBase)} + GST: {currency(vGst)} = <strong>{currency(vTotal)}</strong></p>
                            <p className="opacity-70">Company share — Base: {currency(cShareBase)} + GST: {currency(cShareGst)} = {currency(cShareTotal)}</p>
                          </div>
                        );
                      })}
                      {companyItems.length > 0 && (() => {
                        const cBase  = companyItems.reduce((s, i) => s + (i.companyBase  ?? 0), 0);
                        const cGst   = companyItems.reduce((s, i) => s + (i.companyGst   ?? 0), 0);
                        const cTotal = companyItems.reduce((s, i) => s + (i.companyTotal ?? 0), 0);
                        return (
                          <div className="rounded border border-border/50 px-2 py-1.5 space-y-0.5">
                            <p className="font-semibold text-text">Company (100%)</p>
                            <p>Base: {currency(cBase)} + GST: {currency(cGst)} = <strong>{currency(cTotal)}</strong></p>
                          </div>
                        );
                      })()}
                      <div className="border-t border-border/50 pt-1 space-y-0.5">
                        {selectedInvoice.vendorTotal !== undefined && (
                          <p>Vendor total: <strong>{currency(selectedInvoice.vendorTotal)}</strong></p>
                        )}
                        <p>Company total: <strong>{currency(selectedInvoice.companyTotal ?? 0)}</strong></p>
                      </div>
                    </div>
                  );
                }
                // Old format fallback
                if (selectedInvoice.vendorTotal !== undefined) {
                  return (
                    <div className="rounded-lg border border-border bg-panel px-3 py-2 text-xs text-muted space-y-0.5">
                      <p className="font-semibold text-text">Revenue Split ({selectedInvoice.vendorSharePercent ?? 80}% vendor)</p>
                      <p>Vendor — Base: {currency(selectedInvoice.vendorBase ?? 0)} + GST: {currency(selectedInvoice.vendorGst ?? 0)} = <strong>{currency(selectedInvoice.vendorTotal)}</strong></p>
                      <p>Company — Base: {currency(selectedInvoice.companyBase ?? 0)} + GST: {currency(selectedInvoice.companyGst ?? 0)} = <strong>{currency(selectedInvoice.companyTotal ?? 0)}</strong></p>
                    </div>
                  );
                }
                if (selectedInvoice.companyTotal !== undefined) {
                  return (
                    <div className="rounded-lg border border-border bg-panel px-3 py-2 text-xs text-muted">
                      <p>Company game — Full amount: {currency(selectedInvoice.companyTotal)}</p>
                    </div>
                  );
                }
                return null;
              })()}
            </div>
          ) : (
            <p className="text-sm text-muted">{loading ? "Loading invoice..." : "Invoice not found."}</p>
          )}
        </DetailPanel>
      ) : null}

      {view === "revenue" ? (
        <>
          <FilterBar>
            <FilterField label="From">
              <input
                className="ui-field min-h-10"
                type="date"
                value={searchParams.get("from") ?? ""}
                onChange={(event) => {
                  const next = new URLSearchParams(searchParams);
                  if (event.target.value) next.set("from", event.target.value);
                  else next.delete("from");
                  setSearchParams(next);
                }}
              />
            </FilterField>
            <FilterField label="To">
              <input
                className="ui-field min-h-10"
                type="date"
                value={searchParams.get("to") ?? ""}
                onChange={(event) => {
                  const next = new URLSearchParams(searchParams);
                  if (event.target.value) next.set("to", event.target.value);
                  else next.delete("to");
                  setSearchParams(next);
                }}
              />
            </FilterField>
          </FilterBar>

          <DetailPanel title="Revenue Summary">
            {revenueSummary ? (
              <div className="space-y-2 text-sm text-text">
                <p>Total revenue: {currency(revenueSummary.totalRevenue)}</p>
                <p>Total transactions: {revenueSummary.totalTransactions}</p>
                <p>Average value: {currency(revenueSummary.averageTransactionValue)}</p>
                <p>Refund count: {revenueSummary.refundsCount}</p>
                <p>Refund value: {currency(revenueSummary.refundsValue)}</p>
                <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                  {Object.entries(revenueSummary.paymentMethodBreakdown).map(([method, amount]) => (
                    <div key={method} className="rounded-lg border border-border bg-panel px-3 py-2">
                      {method}: {currency(amount)}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">{loading ? "Loading revenue summary..." : "No data available."}</p>
            )}
          </DetailPanel>
        </>
      ) : null}

      {view === "helicopter" ? (
        <>
          <SummaryCards
            items={[
              { id: "activities", label: "Activities", value: String(heliActivities.length), tone: "info" },
              { id: "payments", label: "Payments Sent", value: String(heliPayments.length), tone: "success" },
              {
                id: "total-final",
                label: "Final Amount Total",
                value: currency(heliPayments.reduce((sum, payment) => sum + payment.finalAmount, 0)),
                tone: "warning"
              },
              {
                id: "paid-count",
                label: "Paid",
                value: String(heliPayments.filter((payment) => payment.status === "Paid").length),
                tone: "muted"
              }
            ]}
          />

          <div className={`mt-4 grid grid-cols-1 gap-4 ${canMutateHelicopter ? "xl:grid-cols-2" : ""}`}>
            {canMutateHelicopter ? (
              <DetailPanel title="Send Payment Link">
                <form className="grid grid-cols-1 gap-2 md:grid-cols-2" onSubmit={onSendHelicopterPayment}>
                  <input className="ui-field min-h-10" name="customerName" placeholder="Customer name" required />
                  <input className="ui-field min-h-10" name="phone" placeholder="Phone number" required />
                  <select className="ui-field min-h-10" name="activityId" required>
                    <option value="">Select activity</option>
                    {heliActivities.filter((activity) => activity.status === "Active").map((activity) => (
                      <option key={activity.id} value={activity.id}>
                        {activity.name} ({currency(activity.amount)})
                      </option>
                    ))}
                  </select>
                  <input
                    className="ui-field min-h-10"
                    name="discountPercentage"
                    type="number"
                    min={0}
                    max={100}
                    defaultValue={0}
                  />
                  <button type="submit" className="ui-btn ui-btn-primary">
                    Send Payment
                  </button>
                </form>
              </DetailPanel>
            ) : null}

            <DetailPanel title="Activity Catalog">
              {canMutateHelicopter ? (
                <form className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-4" onSubmit={onCreateHelicopterActivity}>
                  <input className="ui-field min-h-10" name="name" placeholder="Activity name" required />
                  <input className="ui-field min-h-10" name="amount" type="number" min={1} placeholder="Amount" required />
                  <select className="ui-field min-h-10" name="status" defaultValue="Active">
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                  <button type="submit" className="rounded-lg border border-info/45 bg-info/10 px-3 py-1.5 text-sm font-semibold text-info">
                    Add
                  </button>
                </form>
              ) : null}
              <DataTable
                columns={[
                  { key: "name", header: "Activity", render: (activity) => activity.name },
                  { key: "amount", header: "Amount", render: (activity) => currency(activity.amount) },
                  { key: "status", header: "Status", render: (activity) => activity.status },
                  {
                    key: "actions",
                    header: "Actions",
                    render: (activity) =>
                      canMutateHelicopter ? (
                        <button
                          type="button"
                          onClick={() => void onToggleHelicopterActivityStatus(activity)}
                          className="ui-btn ui-btn-neutral min-h-8 px-2 py-1 text-xs"
                        >
                          Toggle Status
                        </button>
                      ) : (
                        <span className="text-xs text-muted">Read-only</span>
                      )
                  }
                ]}
                rows={heliActivities}
                rowKey={(activity) => activity.id}
                emptyMessage={loading ? "Loading activities..." : "No helicopter activities configured."}
              />
            </DetailPanel>
          </div>

          <div className="mt-4">
            <DataTable
              columns={[
                { key: "customer", header: "Customer", render: (payment) => payment.customerName },
                { key: "phone", header: "Phone", render: (payment) => payment.phone },
                { key: "activity", header: "Activity", render: (payment) => payment.activityName },
                { key: "base", header: "Base", render: (payment) => currency(payment.baseAmount) },
                { key: "discount", header: "Discount", render: (payment) => `${payment.discountPercentage}%` },
                { key: "final", header: "Final", render: (payment) => currency(payment.finalAmount) },
                { key: "status", header: "Status", render: (payment) => payment.status },
                { key: "created", header: "Created", render: (payment) => new Date(payment.createdAt).toLocaleString() }
              ]}
              rows={heliPayments}
              rowKey={(payment) => payment.id}
              emptyMessage={loading ? "Loading helicopter payments..." : "No helicopter payments available."}
            />
          </div>
        </>
      ) : null}
    </ModulePageLayout>
  );
};

export default BillingModule;
