import { useMemo, useState } from "react";
import { LeadRecord } from "../../../api/types";
import { AsyncContent } from "../../../components/ui/AsyncContent";
import { DataTable, DataTableColumn } from "../../../components/ui/DataTable";
import { FeedbackBannerStack } from "../../../components/ui/FeedbackBanner";
import { useAuth } from "../../auth/auth-context";
import {
  formatDateTime,
  getFeedbackTimestamp,
  resolveFeedbackOutcomeLabel
} from "../helpers";
import { feedbackSubmittedStatuses } from "../constants";
import { useLeadsData } from "../hooks/useLeadsData";
import type { FeedbackOutcome } from "../types";
import { LeadDetailPopup } from "../components/LeadDetailPopup";

export const FeedbackView = () => {
  const { session } = useAuth();
  const [popupLeadId, setPopupLeadId] = useState<string | null>(null);

  const role = session?.user.role;
  const token = session?.token;

  const leadsData = useLeadsData({ view: "feedback", token, session, role });
  const {
    sortedLeads,
    loading,
    error,
    successMessage,
    resolveTelecallerName,
    reloadLeadList
  } = leadsData;

  const resolveFeedbackTelecallerName = (lead: LeadRecord): string | null =>
    resolveTelecallerName(lead.feedbackSubmittedBy ?? lead.assignedTo);

  const columns: DataTableColumn<LeadRecord>[] = useMemo(
    () => [
      {
        key: "customer",
        header: "Customer Name",
        render: (lead) => <span>{lead.customerName}</span>
      },
      {
        key: "phone",
        header: "Mobile Number",
        render: (lead) => <span>{lead.customerPhone || "-"}</span>
      },
      {
        key: "telecaller",
        header: "Telecaller Name",
        render: (lead) => <span>{resolveFeedbackTelecallerName(lead) ?? "-"}</span>
      },
      {
        key: "feedback",
        header: "Feedback Message",
        render: (lead) => <span>{lead.feedbackNotes || "-"}</span>
      },
      {
        key: "callResult",
        header: "Call Result",
        render: (lead) => (
          <span>
            {feedbackSubmittedStatuses.includes(lead.status)
              ? resolveFeedbackOutcomeLabel(lead.status as FeedbackOutcome)
              : "-"}
          </span>
        )
      },
      {
        key: "timestamp",
        header: "Timestamp",
        render: (lead) => <span>{formatDateTime(getFeedbackTimestamp(lead))}</span>
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session]
  );

  if (!session) return null;

  return (
    <>
      <div className="mb-3 space-y-3">
        <FeedbackBannerStack error={error} success={successMessage} />
      </div>

      <AsyncContent
        loading={loading && sortedLeads.length === 0}
        error={!sortedLeads.length ? error : null}
        isEmpty={!loading && !error && sortedLeads.length === 0}
        emptyTitle="No feedback submitted"
        emptyDescription="Submitted call outcomes will appear here once a telecaller logs feedback."
        loadingTitle="Loading leads"
        loadingDescription="Refreshing submitted feedback notes, call outcomes, and timestamps."
        onRetry={() => void reloadLeadList()}
      >
        <DataTable
          columns={columns}
          rows={sortedLeads}
          rowKey={(lead) => lead.id}
          emptyMessage="No feedback records found."
          onRowClick={(lead) => setPopupLeadId(lead.id)}
        />
      </AsyncContent>

      <LeadDetailPopup leadId={popupLeadId} onClose={() => setPopupLeadId(null)} />
    </>
  );
};
