import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { reportsApi } from "../../api/reports";
import { usersApi } from "../../api/users";
import {
  CallHistoryRecord,
  OperationsReportRecord,
  RevenueReportRecord,
  ShiftSummaryReportRecord,
  StaffInsightRecord,
  UserRecord
} from "../../api/types";
import { CallTypeBadge } from "../../components/ui/CallTypeBadge";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { DataTable } from "../../components/ui/DataTable";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { FilterBar, FilterField } from "../../components/ui/FilterBar";
import { MetricStrip } from "../../components/ui/MetricStrip";
import { SummaryCards } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";

export type ReportsView = "operations" | "revenue" | "shifts" | "callHistory" | "insights";

const subnav = [
  { label: "Operations", to: "/reports/operations" },
  { label: "Revenue", to: "/reports/revenue" },
  { label: "Shifts", to: "/reports/shifts" },
  { label: "Call History", to: "/reports/call-history" },
  { label: "Insights", to: "/reports/insights" }
];

const titleMap: Record<ReportsView, string> = {
  operations: "Operations Report",
  revenue: "Revenue Report",
  shifts: "Shifts Report",
  callHistory: "Call History",
  insights: "Insights"
};

const currency = (value: number): string => `INR ${Math.round(value || 0).toLocaleString("en-IN")}`;
const hoursLabel = (value: number): string => `${Number(value || 0).toFixed(2)} hrs`;
const dateTimeLabel = (value?: string): string => {
  if (!value) {
    return "-";
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
};

const ReportsModule = ({ view }: { view: ReportsView }) => {
  const { session } = useAuth();
  const token = session?.token;
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [staff, setStaff] = useState<UserRecord[]>([]);
  const [callHistory, setCallHistory] = useState<CallHistoryRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [insightsSummary, setInsightsSummary] = useState<{
    outgoingCalls: number;
    incomingCalls: number;
    connectedCalls: number;
    missedCalls: number;
    totalDurationSeconds: number;
    uniqueCustomers: number;
    noAnswerCalls: number;
  } | null>(null);
  const [staffInsights, setStaffInsights] = useState<StaffInsightRecord[]>([]);

  useEffect(() => {
    if (!token) return;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const from = searchParams.get("from") || undefined;
        const to = searchParams.get("to") || undefined;
        const staffId = searchParams.get("staffId") || undefined;

        if (view === "operations") {
          const result = await reportsApi.operations(token);
          setReport(result.report as unknown as Record<string, unknown>);
          setCallHistory([]);
          setStaffInsights([]);
          setNextCursor(undefined);
          setInsightsSummary(null);
        } else if (view === "revenue") {
          const result = await reportsApi.revenue(token, {
            from,
            to
          });
          setReport(result.report);
          setCallHistory([]);
          setStaffInsights([]);
          setNextCursor(undefined);
          setInsightsSummary(null);
        } else if (view === "shifts") {
          const result = await reportsApi.shifts(token, {
            from,
            to
          });
          setReport(result.report);
          setCallHistory([]);
          setStaffInsights([]);
          setNextCursor(undefined);
          setInsightsSummary(null);
        } else if (view === "callHistory") {
          const [historyResult, usersResult] = await Promise.all([
            reportsApi.callHistory(token, {
              from,
              to,
              staffId,
              type: (searchParams.get("type") as "Incoming" | "Outgoing" | "Missed" | null) ?? undefined,
              q: searchParams.get("q") || undefined,
              limit: 100,
              cursor: searchParams.get("cursor") || undefined
            }),
            usersApi.list(token)
          ]);
          setCallHistory(historyResult.records);
          setNextCursor(historyResult.nextCursor);
          setStaff(usersResult.users);
          setReport(null);
          setStaffInsights([]);
          setInsightsSummary(null);
        } else {
          const [insightsResult, usersResult] = await Promise.all([
            reportsApi.insights(token, { from, to, staffId }),
            usersApi.list(token)
          ]);
          setInsightsSummary(insightsResult.summary);
          setStaffInsights(insightsResult.staffInsights);
          setStaff(usersResult.users);
          setReport(null);
          setCallHistory([]);
          setNextCursor(undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load report.");
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, [token, view, searchParams]);

  if (!session || !token) {
    return null;
  }

  const operationsReport = view === "operations" ? (report as OperationsReportRecord | null) : null;
  const revenueReport = view === "revenue" ? (report as RevenueReportRecord | null) : null;
  const shiftsReport = view === "shifts" ? (report as ShiftSummaryReportRecord | null) : null;

  return (
    <ModulePageLayout
      moduleTab="Reports"
      title={titleMap[view]}
      subtitle="Operational, revenue, shift, call, and insight reporting views."
      breadcrumbs={["Pipeline", "Reports", titleMap[view]]}
      subnav={subnav}
    >
      {error ? <p className="mb-3 rounded-lg border border-critical/45 bg-critical/10 px-3 py-2 text-sm text-critical">{error}</p> : null}

      {view !== "operations" ? (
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
          {(view === "callHistory" || view === "insights") ? (
            <FilterField label="Staff">
              <select
                className="ui-field min-h-10"
                value={searchParams.get("staffId") ?? ""}
                onChange={(event) => {
                  const next = new URLSearchParams(searchParams);
                  if (event.target.value) next.set("staffId", event.target.value);
                  else next.delete("staffId");
                  next.delete("cursor");
                  setSearchParams(next);
                }}
              >
                <option value="">All</option>
                {staff.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </FilterField>
          ) : null}
          {view === "callHistory" ? (
            <FilterField label="Type">
              <select
                className="ui-field min-h-10"
                value={searchParams.get("type") ?? ""}
                onChange={(event) => {
                  const next = new URLSearchParams(searchParams);
                  if (event.target.value) next.set("type", event.target.value);
                  else next.delete("type");
                  next.delete("cursor");
                  setSearchParams(next);
                }}
              >
                <option value="">All</option>
                <option value="Incoming">Incoming</option>
                <option value="Outgoing">Outgoing</option>
                <option value="Missed">Missed</option>
              </select>
            </FilterField>
          ) : null}
          {view === "callHistory" ? (
            <FilterField label="Search">
              <input
                className="ui-field min-h-10"
                value={searchParams.get("q") ?? ""}
                onChange={(event) => {
                  const next = new URLSearchParams(searchParams);
                  if (event.target.value) next.set("q", event.target.value);
                  else next.delete("q");
                  next.delete("cursor");
                  setSearchParams(next);
                }}
                placeholder="Customer, number, status"
              />
            </FilterField>
          ) : null}
        </FilterBar>
      ) : null}

      {view === "operations" ? (
        <div className="space-y-4">
          <SummaryCards
            items={[
              { id: "ops-calls", label: "Calls Today", value: String(operationsReport?.totalCalls ?? 0), tone: "info" },
              { id: "ops-bookings", label: "Paid Bookings", value: String(operationsReport?.paidBookingCount ?? 0), tone: "success" },
              { id: "ops-revenue", label: "Revenue Today", value: currency(operationsReport?.totalRevenue ?? 0), tone: "success" },
              {
                id: "ops-track",
                label: "Track Hours",
                value: hoursLabel(operationsReport?.trackMarshallActiveHours ?? 0),
                tone: "warning"
              }
            ]}
          />

          <MetricStrip
            items={[
              { id: "ops-incoming", label: "Incoming Calls", value: String(operationsReport?.incomingCalls ?? 0) },
              { id: "ops-outgoing", label: "Outgoing Calls", value: String(operationsReport?.outgoingCalls ?? 0) },
              { id: "ops-missed", label: "Missed Calls", value: String(operationsReport?.missedCalls ?? 0) },
              { id: "ops-talk", label: "Talk Time (s)", value: String(operationsReport?.totalTalkSeconds ?? 0) }
            ]}
          />

          <DetailPanel title="Operational Snapshot">
            <dl className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2 xl:grid-cols-3">
              <div className="rounded-xl border border-border bg-panel px-4 py-3">
                <dt className="text-xs uppercase tracking-[0.08em] text-muted">Telecallers Online Scope</dt>
                <dd className="mt-1 text-lg font-semibold text-text">{operationsReport?.telecallerCount ?? 0}</dd>
              </div>
              <div className="rounded-xl border border-border bg-panel px-4 py-3">
                <dt className="text-xs uppercase tracking-[0.08em] text-muted">Booking Revenue</dt>
                <dd className="mt-1 text-lg font-semibold text-text">{currency(operationsReport?.bookingRevenue ?? 0)}</dd>
              </div>
              <div className="rounded-xl border border-border bg-panel px-4 py-3">
                <dt className="text-xs uppercase tracking-[0.08em] text-muted">POS Revenue</dt>
                <dd className="mt-1 text-lg font-semibold text-text">{currency(operationsReport?.posRevenue ?? 0)}</dd>
              </div>
              <div className="rounded-xl border border-border bg-panel px-4 py-3">
                <dt className="text-xs uppercase tracking-[0.08em] text-muted">Track Shifts</dt>
                <dd className="mt-1 text-lg font-semibold text-text">{operationsReport?.trackMarshallShiftCount ?? 0}</dd>
              </div>
              <div className="rounded-xl border border-border bg-panel px-4 py-3">
                <dt className="text-xs uppercase tracking-[0.08em] text-muted">Generated</dt>
                <dd className="mt-1 text-sm text-text">{dateTimeLabel(operationsReport?.generatedAt)}</dd>
              </div>
            </dl>
          </DetailPanel>
        </div>
      ) : null}

      {view === "revenue" ? (
        <div className="space-y-4">
          <SummaryCards
            items={[
              { id: "rev-total", label: "Total Revenue", value: currency(revenueReport?.totalRevenue ?? 0), tone: "success" },
              { id: "rev-booking", label: "Bookings", value: currency(revenueReport?.bookingRevenue ?? 0), tone: "info" },
              { id: "rev-pos", label: "POS", value: currency(revenueReport?.posRevenue ?? 0), tone: "warning" },
              {
                id: "rev-average",
                label: "Average Value",
                value: currency(revenueReport?.averageTransactionValue ?? 0),
                tone: "muted"
              }
            ]}
          />

          <MetricStrip
            items={[
              { id: "rev-transactions", label: "Transactions", value: String(revenueReport?.totalTransactions ?? 0) },
              { id: "rev-refunds", label: "Refunds", value: String(revenueReport?.refundsCount ?? 0) },
              { id: "rev-refunds-value", label: "Refund Value", value: currency(revenueReport?.refundsValue ?? 0) },
              { id: "rev-generated", label: "Generated", value: dateTimeLabel(revenueReport?.generatedAt) }
            ]}
          />

          <DetailPanel title="Payment Breakdown">
            <DataTable
              columns={[
                { key: "method", header: "Payment Method", render: (row) => row.method },
                { key: "amount", header: "Amount", render: (row) => currency(row.amount) }
              ]}
              rows={Object.entries(revenueReport?.paymentMethodBreakdown ?? {}).map(([method, amount]) => ({ method, amount }))}
              rowKey={(row) => row.method}
              emptyMessage={loading ? "Loading revenue breakdown..." : "No payment data available."}
            />
          </DetailPanel>
        </div>
      ) : null}

      {view === "shifts" ? (
        <div className="space-y-4">
          <SummaryCards
            items={[
              { id: "shift-total", label: "Total Shifts", value: String(shiftsReport?.totalShiftCount ?? 0), tone: "info" },
              { id: "shift-hours", label: "Active Hours", value: hoursLabel(shiftsReport?.totalActiveHours ?? 0), tone: "success" },
              {
                id: "shift-track-count",
                label: "TrackMarshall Shifts",
                value: String(shiftsReport?.trackMarshallShiftCount ?? 0),
                tone: "warning"
              },
              {
                id: "shift-track-hours",
                label: "TrackMarshall Hours",
                value: hoursLabel(shiftsReport?.trackMarshallActiveHours ?? 0),
                tone: "muted"
              }
            ]}
          />

          <DetailPanel title="Role Coverage">
            <DataTable
              columns={[
                { key: "role", header: "Role", render: (row) => row.role },
                { key: "count", header: "Shifts", render: (row) => String(row.count) }
              ]}
              rows={Object.entries(shiftsReport?.byRole ?? {}).map(([role, count]) => ({ role, count }))}
              rowKey={(row) => row.role}
              emptyMessage={loading ? "Loading shift coverage..." : "No shift coverage data."}
            />
          </DetailPanel>

          <DetailPanel title="Shift Timeline">
            <DataTable
              columns={[
                { key: "user", header: "User", render: (row) => row.userId || "-" },
                { key: "role", header: "Role", render: (row) => row.role },
                { key: "start", header: "Start", render: (row) => dateTimeLabel(row.startTime) },
                { key: "end", header: "End", render: (row) => dateTimeLabel(row.endTime) },
                { key: "hours", header: "Hours", render: (row) => hoursLabel(row.totalActiveHours ?? 0) }
              ]}
              rows={shiftsReport?.shifts ?? []}
              rowKey={(row) => row.id}
              emptyMessage={loading ? "Loading shifts..." : "No shifts found."}
            />
          </DetailPanel>

          <DetailPanel title="TrackMarshall Timeline">
            <DataTable
              columns={[
                { key: "staff", header: "Staff", render: (row) => row.staffName },
                { key: "branch", header: "Branch", render: (row) => row.branchName },
                { key: "start", header: "Login", render: (row) => dateTimeLabel(row.loginTime) },
                { key: "end", header: "Logout", render: (row) => dateTimeLabel(row.logoutTime) },
                { key: "hours", header: "Hours", render: (row) => hoursLabel(row.totalActiveHours ?? 0) }
              ]}
              rows={shiftsReport?.trackMarshallShifts ?? []}
              rowKey={(row) => row.id}
              emptyMessage={loading ? "Loading TrackMarshall shifts..." : "No TrackMarshall shifts found."}
            />
          </DetailPanel>
        </div>
      ) : null}

      {view === "callHistory" ? (
        <>
          <DataTable
            columns={[
              { key: "time", header: "Timestamp", render: (record) => new Date(record.timestamp).toLocaleString() },
              { key: "customer", header: "Customer", render: (record) => record.customerName ?? "-" },
              { key: "number", header: "Number", render: (record) => record.customerNumber },
              { key: "staff", header: "Staff", render: (record) => record.userName },
              { key: "branch", header: "Branch", render: (record) => record.branchId ?? "-" },
              { key: "type", header: "Type", render: (record) => <CallTypeBadge type={record.type} /> },
              { key: "status", header: "Status", render: (record) => record.status },
              { key: "duration", header: "Duration (s)", render: (record) => String(record.durationSeconds) },
              { key: "labels", header: "Labels", render: (record) => record.labelTitles?.join(", ") || "-" }
            ]}
            rows={callHistory}
            rowKey={(record) => record.id}
            emptyMessage={loading ? "Loading call history..." : "No call history records found."}
          />
          {nextCursor ? (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.set("cursor", nextCursor);
                  setSearchParams(next);
                }}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text"
              >
                Load more
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {view === "insights" ? (
        <>
          <MetricStrip
            items={[
              { id: "outgoing", label: "Outgoing", value: String(insightsSummary?.outgoingCalls ?? 0) },
              { id: "incoming", label: "Incoming", value: String(insightsSummary?.incomingCalls ?? 0) },
              { id: "connected", label: "Connected", value: String(insightsSummary?.connectedCalls ?? 0) },
              { id: "missed", label: "Missed", value: String(insightsSummary?.missedCalls ?? 0) }
            ]}
          />
          <div className="mt-4">
            <DataTable
              columns={[
                { key: "staff", header: "Staff", render: (record) => record.staffName },
                { key: "outgoing", header: "Outgoing", render: (record) => String(record.outgoingCalls) },
                { key: "incoming", header: "Incoming", render: (record) => String(record.incomingCalls) },
                { key: "connected", header: "Connected", render: (record) => String(record.connectedCalls) },
                { key: "missed", header: "Missed", render: (record) => String(record.missedCalls) },
                { key: "duration", header: "Talk Time (s)", render: (record) => String(record.totalDurationSeconds) },
                { key: "average", header: "Avg Talk (s)", render: (record) => String(record.averageTalkSeconds ?? 0) }
              ]}
              rows={staffInsights}
              rowKey={(record) => record.userId}
              emptyMessage={loading ? "Loading insights..." : "No staff insights available."}
            />
          </div>
        </>
      ) : null}
    </ModulePageLayout>
  );
};

export default ReportsModule;
