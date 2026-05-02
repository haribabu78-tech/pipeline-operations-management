import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LeadRecord, LeadStatus } from "../../../api/types";
import { AsyncContent } from "../../../components/ui/AsyncContent";
import { DataTable, DataTableColumn } from "../../../components/ui/DataTable";
import { DetailPanel } from "../../../components/ui/DetailPanel";
import { FeedbackBannerStack } from "../../../components/ui/FeedbackBanner";
import { SummaryCards, SummaryCardItem } from "../../../components/ui/SummaryCards";
import { useAuth } from "../../auth/auth-context";
import {
  formatDateTime,
  resolveLeadStatusLabel,
  toWhatsAppHref
} from "../helpers";
import { callbackQueueStatuses, leadStatuses } from "../constants";
import { useLeadsData } from "../hooks/useLeadsData";
import { useLeadFeedback } from "../hooks/useLeadFeedback";
import { readSearchParam, updateSearchParams } from "../../../lib/search-params";
import type { FeedbackOutcome } from "../types";
import { LeadDetailPopup } from "../components/LeadDetailPopup";

export const MyLeadsView = () => {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [popupLeadId, setPopupLeadId] = useState<string | null>(null);

  const role = session?.user.role;
  const token = session?.token;

  const leadsData = useLeadsData({ view: "my", token, session, role });
  const {
    sortedLeads,
    statusCounts,
    loading,
    loadingMoreLeads,
    error,
    successMessage,
    leadsHasMore,
    resolveTelecallerName,
    onLoadMoreLeads,
    reloadLeadList,
    leads,
    setLeads,
    setError,
    setSuccessMessage
  } = leadsData;

  const [selectedLead] = [null as LeadRecord | null];

  const feedback = useLeadFeedback({
    token,
    leads,
    sortedLeads,
    selectedLead,
    view: "my",
    reloadLeadList,
    setLeads,
    setError,
    setSuccessMessage,
    setLoading: () => {}
  });

  const {
    activeFeedbackLead,
    feedbackOutcome,
    setFeedbackOutcome,
    feedbackNotes,
    setFeedbackNotes,
    feedbackFollowUp,
    setFeedbackFollowUp,
    feedbackAction,
    setFeedbackAction,
    openFeedback,
    closeFeedback,
    submitFeedback
  } = feedback;

  const statusFilter = (readSearchParam(searchParams, "status") as LeadStatus | "") || null;
  const sourceFilter = readSearchParam(searchParams, "source") || null;

  const patchSearchParams = (patch: Record<string, string | null | undefined>) => {
    setSearchParams(updateSearchParams(searchParams, patch));
  };

  const resolveAssignedTelecallerName = (lead: LeadRecord): string | null =>
    resolveTelecallerName(lead.assignedTo);

  const canSubmitFeedbackForLead = (lead: LeadRecord): boolean =>
    Boolean(session && role === "Telecaller" && lead.assignedTo?.trim() === session.user.id);

  const isReturningLead = (lead: LeadRecord): boolean => {
    if (!lead.customerPhone) return false;
    const normalized = lead.customerPhone.replace(/\D/g, "");
    return leads.filter((l) => l.id !== lead.id && l.customerPhone?.replace(/\D/g, "") === normalized).length > 0;
  };

  const totalAssignedLeads = statusCounts.Assigned;

  const summaryItems: SummaryCardItem[] = [
    { id: "pending", label: "Pending", value: String(statusCounts.Pending), tone: "warning" },
    { id: "assigned", label: "Total Assigned", value: String(totalAssignedLeads), tone: "info" },
    { id: "completed", label: "Completed", value: String(statusCounts.Completed), tone: "success" },
    { id: "callbacks", label: "Callbacks", value: String(statusCounts.Callback), tone: "critical" }
  ];

  const columns: DataTableColumn<LeadRecord>[] = useMemo(
    () => [
      {
        key: "name",
        header: "Customer",
        render: (lead) => (
          <div>
            <div className="flex items-center gap-2">
              <p>{lead.customerName}</p>
              {isReturningLead(lead) ? (
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full bg-info/20 text-[10px] font-bold text-info"
                  title="Returning Lead"
                >
                  {"↺"}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted">{lead.customerPhone}</p>
          </div>
        )
      },
      { key: "source", header: "Source", render: (lead) => lead.source },
      { key: "status", header: "Status", render: (lead) => resolveLeadStatusLabel(lead) },
      { key: "telecaller", header: "Telecaller", render: (lead) => resolveAssignedTelecallerName(lead) ?? "-" },
      { key: "updated", header: "Updated", render: (lead) => formatDateTime(lead.updatedAt) },
      {
        key: "actions",
        header: "Actions",
        render: (lead) => {
          const whatsappHref = toWhatsAppHref(lead.customerPhone);
          return (
            <div className="flex flex-wrap gap-2">
              {lead.customerPhone ? (
                <a href={`tel:${lead.customerPhone}`} onClick={(e) => e.stopPropagation()} className="ui-btn ui-btn-info min-h-8 px-2 py-1 text-xs">
                  Call
                </a>
              ) : null}
              {whatsappHref ? (
                <a href={whatsappHref} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="ui-btn ui-btn-success min-h-8 px-2 py-1 text-xs">
                  WhatsApp
                </a>
              ) : null}
              {canSubmitFeedbackForLead(lead) ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openFeedback(lead); }}
                  className="rounded-md border border-warning/45 bg-warning/10 px-2 py-1 text-xs font-semibold text-warning"
                >
                  Feedback
                </button>
              ) : null}
            </div>
          );
        }
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, loading, leads, session]
  );

  if (!session) return null;

  return (
    <>
      <div className="mb-3 space-y-3">
        <FeedbackBannerStack error={error} success={successMessage} />
      </div>

      <SummaryCards items={summaryItems} />

      {/* Status filter buttons */}
      <div className="ui-toolbar py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => patchSearchParams({ status: null })}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              !statusFilter ? "border-accent/45 bg-accent/10 text-accent" : "border-border bg-panel text-text"
            }`}
          >
            All
          </button>
          {leadStatuses.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => patchSearchParams({ status })}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                statusFilter === status ? "border-accent/45 bg-accent/10 text-accent" : "border-border bg-panel text-text"
              }`}
            >
              {status} ({statusCounts[status] ?? 0})
            </button>
          ))}
          {sourceFilter ? (
            <button
              type="button"
              onClick={() => patchSearchParams({ source: null })}
              className="rounded-lg border border-critical/45 bg-critical/10 px-3 py-1.5 text-sm font-medium text-critical"
            >
              Source: {sourceFilter} x
            </button>
          ) : null}
        </div>
      </div>

      {/* Active feedback panel */}
      {activeFeedbackLead ? (
        <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr,0.85fr]">
          <DetailPanel title="Call Feedback">
            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-panel px-3 py-3">
                <p className="text-base font-semibold text-text">{activeFeedbackLead.customerName}</p>
                <p className="mt-1 text-sm text-muted">{activeFeedbackLead.customerPhone}</p>
                <p className="mt-2 text-xs uppercase tracking-[0.08em] text-muted">
                  Assigned Telecaller: {resolveAssignedTelecallerName(activeFeedbackLead) ?? "Unassigned"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeFeedbackLead.customerPhone ? (
                  <a href={`tel:${activeFeedbackLead.customerPhone}`} className="ui-btn ui-btn-info min-h-8 px-3 py-1.5 text-xs">
                    Call Customer
                  </a>
                ) : null}
                {toWhatsAppHref(activeFeedbackLead.customerPhone) ? (
                  <a
                    href={toWhatsAppHref(activeFeedbackLead.customerPhone)!}
                    target="_blank"
                    rel="noreferrer"
                    className="ui-btn ui-btn-success min-h-8 px-3 py-1.5 text-xs"
                  >
                    WhatsApp
                  </a>
                ) : null}
              </div>
            </div>
          </DetailPanel>

          <DetailPanel title="Submit Call Outcome">
            <form className="space-y-3" onSubmit={submitFeedback}>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Outcome
                <select
                  className="ui-field min-h-10"
                  value={feedbackOutcome}
                  onChange={(e) => setFeedbackOutcome(e.target.value as FeedbackOutcome)}
                >
                  <option value="Completed">Completed</option>
                  <option value="Callback">Callback</option>
                  <option value="NotInterested">Not Interested</option>
                  <option value="NoAnswer">Not Answered</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Notes
                <textarea
                  className="ui-field min-h-10"
                  rows={4}
                  value={feedbackNotes}
                  onChange={(e) => setFeedbackNotes(e.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Next Action
                <input className="ui-field min-h-10" value={feedbackAction} onChange={(e) => setFeedbackAction(e.target.value)} />
              </label>
              <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                Follow-up Date
                <input
                  className="ui-field min-h-10"
                  type="datetime-local"
                  value={feedbackFollowUp}
                  onChange={(e) => setFeedbackFollowUp(e.target.value)}
                />
              </label>
              {callbackQueueStatuses.includes(feedbackOutcome) ? (
                <p className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-warning">
                  This outcome will also place the lead in the Callbacks section for follow-up tracking.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={closeFeedback}
                  className="rounded-lg border border-border bg-panel px-3 py-1.5 text-sm font-semibold text-text"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg border border-success/45 bg-success/10 px-3 py-1.5 text-sm font-semibold text-success disabled:opacity-70"
                >
                  Submit feedback
                </button>
              </div>
            </form>
          </DetailPanel>
        </div>
      ) : null}

      {/* Data table */}
      <AsyncContent
        loading={loading && sortedLeads.length === 0}
        error={!sortedLeads.length ? error : null}
        isEmpty={!loading && !error && sortedLeads.length === 0}
        emptyTitle="No leads found"
        emptyDescription="Adjust the status or source filters, or add new leads to populate this view."
        loadingTitle="Loading leads"
        loadingDescription="Refreshing lead ownership, status, and source filters."
        onRetry={() => void reloadLeadList()}
      >
        <DataTable columns={columns} rows={sortedLeads} rowKey={(lead) => lead.id} emptyMessage="No leads found for current filters." onRowClick={(lead) => setPopupLeadId(lead.id)} />
        {leadsHasMore ? (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => void onLoadMoreLeads()}
              disabled={loadingMoreLeads}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-semibold text-text disabled:opacity-60"
            >
              {loadingMoreLeads ? "Loading..." : "Load More"}
            </button>
          </div>
        ) : null}
      </AsyncContent>

      <LeadDetailPopup leadId={popupLeadId} onClose={() => setPopupLeadId(null)} />
    </>
  );
};
