import type { LeadRecord } from "../../../api/types";
import type { FeedbackOutcome } from "../types";
import { formatDateTime, resolveFeedbackOutcomeLabel, safeTimestamp } from "../helpers";

export const LeadActivityTimeline = ({ lead }: { lead: LeadRecord }) => {
  const activities = [
    {
      id: "created",
      label: "Lead Created",
      timestamp: lead.createdAt,
      details: `Source: ${lead.source}`,
      icon: "★"
    },
    lead.assignedTo ? {
      id: "assigned",
      label: "Assigned",
      timestamp: lead.updatedAt, // Approximate if we don't track assignment time separately
      details: `To: ${lead.assignedTo}`,
      icon: "→"
    } : null,
    lead.feedbackSubmittedAt ? {
      id: "feedback",
      label: "Feedback Submitted",
      timestamp: lead.feedbackSubmittedAt,
      details: `${resolveFeedbackOutcomeLabel(lead.status as FeedbackOutcome)} - ${lead.feedbackNotes || "No notes"}`,
      icon: "✓"
    } : null,
    lead.followUpDate ? {
      id: "followup",
      label: "Follow-up Scheduled",
      timestamp: lead.updatedAt,
      details: `For: ${formatDateTime(lead.followUpDate)}`,
      icon: "⏰"
    } : null
  ].filter(Boolean).sort((a, b) => safeTimestamp(b!.timestamp) - safeTimestamp(a!.timestamp));

  return (
    <div className="rounded-xl border border-border bg-panel p-4">
      <h3 className="mb-4 font-display text-lg font-semibold text-text">Activity Timeline</h3>
      <div className="relative space-y-6 pl-4 before:absolute before:bottom-0 before:left-[11px] before:top-2 before:w-[2px] before:bg-border">
        {activities.map((activity) => (
          <div key={activity!.id} className="relative pl-6">
            <div className="absolute left-0 top-1 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-xs text-muted shadow-sm">
              {activity!.icon}
            </div>
            <div>
              <p className="font-medium text-text">{activity!.label}</p>
              <p className="text-xs text-muted">{formatDateTime(activity!.timestamp)}</p>
              {activity!.details && <p className="mt-1 text-sm text-muted/80">{activity!.details}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
