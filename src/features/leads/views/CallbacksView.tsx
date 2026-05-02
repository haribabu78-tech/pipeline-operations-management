import { useMemo, useState } from "react";
import { LeadRecord } from "../../../api/types";
import { AsyncContent } from "../../../components/ui/AsyncContent";
import { DataTable, DataTableColumn } from "../../../components/ui/DataTable";
import { DetailPanel } from "../../../components/ui/DetailPanel";
import { FeedbackBannerStack } from "../../../components/ui/FeedbackBanner";
import { SummaryCards, SummaryCardItem } from "../../../components/ui/SummaryCards";
import { useAuth } from "../../auth/auth-context";
import {
  formatDateTime,
  getFeedbackTimestamp,
  toWhatsAppHref
} from "../helpers";
import { callbackQueueStatuses } from "../constants";
import { useLeadsData } from "../hooks/useLeadsData";
import { useLeadFeedback } from "../hooks/useLeadFeedback";
import type { FeedbackOutcome } from "../types";
import { LeadDetailPopup } from "../components/LeadDetailPopup";

export const CallbacksView = () => {
  const { session } = useAuth();
  const [popupLeadId, setPopupLeadId] = useState<string | null>(null);

  const role = session?.user.role;
  const token = session?.token;

  const leadsData = useLeadsData({ view: "callbacks", token, session, role });
  const {
    sortedLeads,
    statusCounts,
    loading,
    error,
    successMessage,
    resolveTelecallerName,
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
    view: "callbacks",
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

  const resolveFeedbackTelecallerName = (lead: LeadRecord): string | null =>
    resolveTelecallerName(lead.feedbackSubmittedBy ?? lead.assignedTo);

  const canSubmitFeedbackForLead = (lead: LeadRecord): boolean =>
    Boolean(session && role === "Telecaller" && lead.assignedTo?.trim() === session.user.id);

  const summaryItems: SummaryCardItem[] = [
    { id: "queue", label: "Queue Total", value: String(sortedLeads.length), tone: "critical" },
    { id: "callbacks", label: "Callback", value: String(statusCounts.Callback), tone: "warning" },
    { id: "noanswer", label: "Not Answered", value: String(statusCounts.NoAnswer), tone: "info" },
    {
      id: "scheduled",
      label: "Scheduled",
      value: String(sortedLeads.filter((lead) => Boolean(lead.followUpDate)).length),
      tone: "success"
    }
  ];

  const columns: DataTableColumn<LeadRecord>[] = useMemo(
    () => [
      {
        key: "customer",
        header: "Customer",
        render: (lead) => (
          <div>
            <p>{lead.customerName}</p>
            <p className="text-xs text-muted">{lead.customerPhone}</p>
          </div>
        )
      },
      {
        key: "telecaller",
        header: "Telecaller",
        render: (lead) => <span>{resolveFeedbackTelecallerName(lead) ?? "-"}</span>
      },
      {
        key: "feedback",
        header: "Feedback Note",
        render: (lead) => <span>{lead.feedbackNotes || "-"}</span>
      },
      {
        key: "requestedAt",
        header: "Callback Request Time",
        render: (lead) => <span>{formatDateTime(getFeedbackTimestamp(lead))}</span>
      },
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
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="ui-btn ui-btn-success min-h-8 px-2 py-1 text-xs"
                >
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

      {/* Active feedback panel */}
      {activeFeedbackLead ? (
        <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr,0.85fr]">
          <DetailPanel title="Call Feedback">
            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-panel px-3 py-3">
                <p className="text-base font-semibold text-text">{activeFeedbackLead.customerName}</p>
                <p className="mt-1 text-sm text-muted">{activeFeedbackLead.customerPhone}</p>
                <p className="mt-2 text-xs uppercase tracking-[0.08em] text-muted">
                  Assigned Telecaller: {resolveFeedbackTelecallerName(activeFeedbackLead) ?? "Unassigned"}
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

      <AsyncContent
        loading={loading && sortedLeads.length === 0}
        error={!sortedLeads.length ? error : null}
        isEmpty={!loading && !error && sortedLeads.length === 0}
        emptyTitle="No callbacks queued"
        emptyDescription="Callback and not answered leads will appear here after feedback is submitted."
        loadingTitle="Loading leads"
        loadingDescription="Refreshing callback requests and not answered follow-ups."
        onRetry={() => void reloadLeadList()}
      >
        <DataTable
          columns={columns}
          rows={sortedLeads}
          rowKey={(lead) => lead.id}
          emptyMessage="No callback leads found."
          onRowClick={(lead) => setPopupLeadId(lead.id)}
        />
      </AsyncContent>

      <LeadDetailPopup leadId={popupLeadId} onClose={() => setPopupLeadId(null)} />
    </>
  );
};
