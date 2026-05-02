import { useSearchParams } from "react-router-dom";
import { AsyncContent } from "../../../components/ui/AsyncContent";
import { DataTable } from "../../../components/ui/DataTable";
import { DetailPanel } from "../../../components/ui/DetailPanel";
import { FeedbackBannerStack } from "../../../components/ui/FeedbackBanner";
import { FilterBar, FilterField } from "../../../components/ui/FilterBar";
import { useAuth } from "../../auth/auth-context";
import { formatCurrency } from "../helpers";
import { useLeadsData } from "../hooks/useLeadsData";
import { updateSearchParams } from "../../../lib/search-params";

export const AnalyticsView = () => {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const role = session?.user.role;
  const token = session?.token;

  const leadsData = useLeadsData({ view: "analytics", token, session, role });
  const {
    leads,
    loading,
    error,
    successMessage,
    analyticsMetrics,
    telecallerPerformance,
    reloadLeadList,
    reloadTelecallerMonthlyPerformance
  } = leadsData;

  const patchSearchParams = (patch: Record<string, string | null | undefined>) => {
    setSearchParams(updateSearchParams(searchParams, patch));
  };

  if (!session) return null;

  return (
    <>
      <div className="mb-3 space-y-3">
        <FeedbackBannerStack error={error} success={successMessage} />
      </div>

      <AsyncContent
        loading={loading && leads.length === 0}
        error={!leads.length ? error : null}
        isEmpty={!loading && !error && leads.length === 0}
        emptyTitle="No analytics data available"
        emptyDescription="Lead analytics will appear once records are available for this branch."
        loadingTitle="Loading analytics"
        loadingDescription="Refreshing lead metrics, source mix, and telecaller performance."
        onRetry={() => void Promise.all([reloadLeadList(), reloadTelecallerMonthlyPerformance()])}
      >
        <FilterBar>
          <FilterField label="Performance Month">
            <input
              className="ui-field min-h-10"
              type="month"
              value={searchParams.get("month") ?? ""}
              onChange={(e) => patchSearchParams({ month: e.target.value || null })}
            />
          </FilterField>
        </FilterBar>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {/* Telecaller Performance Table */}
          <div className="xl:col-span-2">
            <DetailPanel title="Telecaller Performance">
              <DataTable
                columns={[
                  { key: "telecallerName", header: "Telecaller Name", render: (row) => row.telecallerName },
                  { key: "assignedCustomers", header: "Customers Assigned", render: (row) => row.assignedCustomers },
                  { key: "feedbacksSubmitted", header: "Feedbacks Submitted", render: (row) => row.feedbacksSubmitted },
                  { key: "bookingCount", header: "Bookings", render: (row) => row.bookingCount },
                  { key: "bookedAmount", header: "Booked Amount", render: (row) => formatCurrency(row.bookedAmount) },
                  {
                    key: "targetAmount",
                    header: "Target",
                    render: (row) => (row.hasPlan ? formatCurrency(row.targetAmount) : "-")
                  },
                  {
                    key: "achievementPercent",
                    header: "Progress",
                    render: (row) => (row.hasPlan ? `${Math.round(row.achievementPercent)}%` : "-")
                  },
                  { key: "highestReachedSlabLabel", header: "Current Slab", render: (row) => row.highestReachedSlabLabel },
                  {
                    key: "estimatedIncentiveTotal",
                    header: "Estimated Incentive",
                    render: (row) => formatCurrency(row.estimatedIncentiveTotal)
                  }
                ]}
                rows={telecallerPerformance}
                rowKey={(row) => row.telecallerId}
                emptyMessage="No telecaller assignments found."
              />
            </DetailPanel>
          </div>

          {/* Status Distribution */}
          <DetailPanel title="Status Distribution">
            <ul className="space-y-2 text-sm">
              {Object.entries(analyticsMetrics.byStatus).map(([status, value]) => (
                <li key={status} className="flex items-center justify-between rounded-lg border border-border bg-panel px-3 py-2">
                  <span>{status}</span>
                  <span className="font-semibold">{value}</span>
                </li>
              ))}
            </ul>
          </DetailPanel>

          {/* Source Mix */}
          <DetailPanel title="Source Mix">
            <ul className="space-y-2 text-sm">
              {Object.entries(analyticsMetrics.sourceBreakdown).map(([source, value]) => (
                <li key={source} className="flex items-center justify-between rounded-lg border border-border bg-panel px-3 py-2">
                  <span>{source}</span>
                  <span className="font-semibold">{value}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted">
              Conversion Rate: {Math.round(analyticsMetrics.conversionRate * 100)}%
            </p>
          </DetailPanel>
        </div>
      </AsyncContent>
    </>
  );
};
