import { Navigate } from "react-router-dom";
import { AsyncContent } from "../../../components/ui/AsyncContent";
import { DataTable } from "../../../components/ui/DataTable";
import { FeedbackBannerStack } from "../../../components/ui/FeedbackBanner";
import { FilterBar, FilterField } from "../../../components/ui/FilterBar";
import { useAuth } from "../../auth/auth-context";
import { formatDateTime } from "../helpers";
import { useSuperfoneData } from "../hooks/useSuperfoneData";
import { readClampedNumberSearchParam, readSearchParam } from "../../../lib/search-params";
import { useSearchParams } from "react-router-dom";

export const SuperfoneView = () => {
  const { session } = useAuth();
  const [searchParams] = useSearchParams();

  const role = session?.user.role;
  const token = session?.token;
  const canManageSuperfone = role === "Owner" || role === "Admin";

  const sfPhone = readSearchParam(searchParams, "sfPhone");
  const sfFrom = readSearchParam(searchParams, "sfFrom");
  const sfTo = readSearchParam(searchParams, "sfTo");
  const sfLimit = readClampedNumberSearchParam(searchParams, "sfLimit", 200, { min: 1, max: 500 });

  const {
    superfoneEvents,
    loading,
    error,
    fetchSuperfoneEventsData,
    onSetSuperfoneFilter
  } = useSuperfoneData({ view: "superfone", token, canManageSuperfone });

  if (!session) return null;

  if (!canManageSuperfone) {
    return <Navigate replace to="/leads/pool" />;
  }

  return (
    <>
      <div className="mb-3 space-y-3">
        <FeedbackBannerStack error={error} />
      </div>

      <FilterBar>
        <FilterField label="Phone">
          <input
            className="ui-field min-h-10"
            value={sfPhone}
            onChange={(e) => onSetSuperfoneFilter("sfPhone", e.target.value)}
            placeholder="+91..."
          />
        </FilterField>
        <FilterField label="From">
          <input
            className="ui-field min-h-10"
            type="datetime-local"
            value={sfFrom}
            onChange={(e) => onSetSuperfoneFilter("sfFrom", e.target.value)}
          />
        </FilterField>
        <FilterField label="To">
          <input
            className="ui-field min-h-10"
            type="datetime-local"
            value={sfTo}
            onChange={(e) => onSetSuperfoneFilter("sfTo", e.target.value)}
          />
        </FilterField>
        <FilterField label="Limit">
          <input
            className="ui-field min-h-10"
            type="number"
            min={1}
            max={500}
            value={String(sfLimit)}
            onChange={(e) => onSetSuperfoneFilter("sfLimit", e.target.value)}
          />
        </FilterField>
        <div className="flex items-end">
          <button
            type="button"
            onClick={() => void fetchSuperfoneEventsData()}
            disabled={loading}
            className="rounded-lg border border-info/45 bg-info/10 px-3 py-2 text-sm font-semibold text-info disabled:opacity-70"
          >
            Refresh
          </button>
        </div>
      </FilterBar>

      <AsyncContent
        loading={loading && superfoneEvents.length === 0}
        error={!superfoneEvents.length ? error : null}
        isEmpty={!loading && !error && superfoneEvents.length === 0}
        emptyTitle="No Superfone events found"
        emptyDescription="Wait for the next webhook pull."
        loadingTitle="Loading Superfone events"
        loadingDescription="Refreshing webhook events."
        onRetry={() => void fetchSuperfoneEventsData()}
      >
        <DataTable
          columns={[
            { key: "receivedAt", header: "Received", render: (eventRow) => formatDateTime(eventRow.receivedAt) },
            { key: "event", header: "Event", render: (eventRow) => eventRow.event || "-" },
            {
              key: "customer",
              header: "Customer",
              render: (eventRow) => (
                <div>
                  <p>{eventRow.customerName || "-"}</p>
                  <p className="text-xs text-muted">{eventRow.customerPhone || "-"}</p>
                </div>
              )
            },
            {
              key: "staff",
              header: "Staff",
              render: (eventRow) => (
                <div>
                  <p>{eventRow.staffName || "-"}</p>
                  <p className="text-xs text-muted">{eventRow.staffPhone || "-"}</p>
                </div>
              )
            },
            { key: "callType", header: "Call Type", render: (eventRow) => eventRow.callType || "-" },
            { key: "disposition", header: "Disposition", render: (eventRow) => eventRow.disposition || "-" },
            {
              key: "duration",
              header: "Duration",
              render: (eventRow) => `${eventRow.durationSec ?? 0}s / Ring ${eventRow.ringingSec ?? 0}s`
            },
            {
              key: "labels",
              header: "Labels",
              render: (eventRow) => (eventRow.labelTitles.length > 0 ? eventRow.labelTitles.join(", ") : "-")
            }
          ]}
          rows={superfoneEvents}
          rowKey={(eventRow) => `${eventRow.id}-${eventRow.receivedAt}`}
          emptyMessage="No Superfone events found."
        />
      </AsyncContent>
    </>
  );
};
