import { FormEvent } from "react";
import type { FeedbackOutcome } from "../types";
import { callbackQueueStatuses } from "../constants";

export interface LeadFeedbackFormProps {
  feedbackOutcome: FeedbackOutcome;
  setFeedbackOutcome: (outcome: FeedbackOutcome) => void;
  feedbackNotes: string;
  setFeedbackNotes: (notes: string) => void;
  feedbackFollowUp: string;
  setFeedbackFollowUp: (value: string) => void;
  feedbackAction: string;
  setFeedbackAction: (action: string) => void;
  loading: boolean;
  showCloseAction: boolean;
  onClose?: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export const LeadFeedbackForm = ({
  feedbackOutcome,
  setFeedbackOutcome,
  feedbackNotes,
  setFeedbackNotes,
  feedbackFollowUp,
  setFeedbackFollowUp,
  feedbackAction,
  setFeedbackAction,
  loading,
  showCloseAction,
  onClose,
  onSubmit
}: LeadFeedbackFormProps) => (
  <form className="space-y-3" onSubmit={onSubmit}>
    <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
      Outcome
      <select
        className="ui-field min-h-10"
        value={feedbackOutcome}
        onChange={(event) => setFeedbackOutcome(event.target.value as FeedbackOutcome)}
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
        onChange={(event) => setFeedbackNotes(event.target.value)}
        required
      />
    </label>
    <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
      Next Action
      <input
        className="ui-field min-h-10"
        value={feedbackAction}
        onChange={(event) => setFeedbackAction(event.target.value)}
      />
    </label>
    <label className="grid gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
      Follow-up Date
      <input
        className="ui-field min-h-10"
        type="datetime-local"
        value={feedbackFollowUp}
        onChange={(event) => setFeedbackFollowUp(event.target.value)}
      />
    </label>
    {callbackQueueStatuses.includes(feedbackOutcome) ? (
      <p className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-warning">
        This outcome will also place the lead in the Callbacks section for follow-up tracking.
      </p>
    ) : null}
    <div className="flex flex-wrap gap-2">
      {showCloseAction ? (
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-border bg-panel px-3 py-1.5 text-sm font-semibold text-text"
        >
          Close
        </button>
      ) : null}
      <button
        type="submit"
        disabled={loading}
        className="rounded-lg border border-success/45 bg-success/10 px-3 py-1.5 text-sm font-semibold text-success disabled:opacity-70"
      >
        Submit feedback
      </button>
    </div>
  </form>
);
