import type { LeadRecord } from "../../../api/types";
import type { FeedbackOutcome } from "../types";
import {
  formatDateTime,
  getFeedbackTimestamp,
  hasSubmittedFeedback,
  resolveFeedbackOutcomeLabel,
  resolveLeadStatusLabel,
  safeTimestamp
} from "../helpers";

export const PreviousInteractionCard = ({ history, currentLeadId }: { history: LeadRecord[]; currentLeadId: string }) => {
  // Filter out the current lead and sort by updated/feedback time
  const previousLeads = history
    .filter((l) => l.id !== currentLeadId)
    .sort((a, b) => safeTimestamp(getFeedbackTimestamp(b)) - safeTimestamp(getFeedbackTimestamp(a)));

  if (previousLeads.length === 0) return null;

  const lastInteraction = previousLeads[0];
  const hasFeedback = hasSubmittedFeedback(lastInteraction);

  return (
    <div className="mb-4 rounded-xl border border-info/30 bg-info/5 p-4">
      <div className="flex items-center gap-2 mb-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-info/20 text-xs font-bold text-info">
          ↺
        </span>
        <h3 className="font-semibold text-info">Previous Interaction</h3>
        <span className="text-xs text-muted ml-auto">
          {formatDateTime(getFeedbackTimestamp(lastInteraction) || lastInteraction.updatedAt)}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-muted uppercase tracking-wider">Telecaller</p>
          <p className="font-medium text-text">{lastInteraction.feedbackSubmittedBy || lastInteraction.assignedTo || "Unknown"}</p>
        </div>
        <div>
          <p className="text-xs text-muted uppercase tracking-wider">Outcome</p>
          <p className="font-medium text-text">
            {hasFeedback ? resolveFeedbackOutcomeLabel(lastInteraction.status as FeedbackOutcome) : resolveLeadStatusLabel(lastInteraction)}
          </p>
        </div>
        <div className="md:col-span-2 lg:col-span-1">
          <p className="text-xs text-muted uppercase tracking-wider">Notes</p>
          <p className="text-sm text-text line-clamp-2">{lastInteraction.feedbackNotes || "No notes provided."}</p>
        </div>
      </div>
    </div>
  );
};
