import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { leadsApi } from "../../../api/leads";
import { LeadRecord } from "../../../api/types";
import { useAsyncAction } from "../../shared/useAsyncAction";
import { toDateTimeLocalValue } from "../helpers";
import { callbackQueueStatuses, feedbackSubmittedStatuses } from "../constants";
import type { FeedbackOutcome, LeadsView } from "../types";

interface UseLeadFeedbackParams {
  token: string | undefined;
  leads: LeadRecord[];
  sortedLeads: LeadRecord[];
  selectedLead: LeadRecord | null;
  view: LeadsView;
  reloadLeadList: () => Promise<void>;
  setLeads: React.Dispatch<React.SetStateAction<LeadRecord[]>>;
  setSelectedLead?: React.Dispatch<React.SetStateAction<LeadRecord | null>>;
  setError: (value: string | null) => void;
  setSuccessMessage: (value: string | null) => void;
  setLoading: (value: boolean) => void;
}

export const useLeadFeedback = ({
  token,
  leads,
  sortedLeads,
  selectedLead,
  view,
  reloadLeadList,
  setLeads,
  setSelectedLead,
  setError,
  setSuccessMessage,
  setLoading
}: UseLeadFeedbackParams) => {
  const navigate = useNavigate();

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const [activeFeedbackLeadId, setActiveFeedbackLeadId] = useState<string | null>(null);
  const [feedbackOutcome, setFeedbackOutcome] = useState<FeedbackOutcome>("Completed");
  const [feedbackNotes, setFeedbackNotes] = useState("");
  const [feedbackFollowUp, setFeedbackFollowUp] = useState("");
  const [feedbackAction, setFeedbackAction] = useState("Call again");

  // ---------------------------------------------------------------------------
  // Async action runner
  // ---------------------------------------------------------------------------
  const run = useAsyncAction({
    setBusy: setLoading,
    setError,
    setSuccess: setSuccessMessage
  });

  // ---------------------------------------------------------------------------
  // Form helpers
  // ---------------------------------------------------------------------------
  const resetFeedbackForm = useCallback(() => {
    setFeedbackOutcome("Completed");
    setFeedbackNotes("");
    setFeedbackFollowUp("");
    setFeedbackAction("Call again");
  }, []);

  const populateFeedbackForm = useCallback((lead: LeadRecord) => {
    const nextOutcome = feedbackSubmittedStatuses.includes(lead.status)
      ? (lead.status as FeedbackOutcome)
      : "Completed";
    setFeedbackOutcome(nextOutcome);
    setFeedbackNotes(lead.feedbackNotes ?? "");
    setFeedbackFollowUp(toDateTimeLocalValue(lead.followUpDate));
    setFeedbackAction(lead.nextAction ?? "Call again");
  }, []);

  // ---------------------------------------------------------------------------
  // Open / close
  // ---------------------------------------------------------------------------
  const openFeedback = useCallback(
    (lead: LeadRecord) => {
      setActiveFeedbackLeadId(lead.id);
      populateFeedbackForm(lead);
    },
    [populateFeedbackForm]
  );

  const closeFeedback = useCallback(() => {
    setActiveFeedbackLeadId(null);
    resetFeedbackForm();
  }, [resetFeedbackForm]);

  // Reset active feedback when switching away from list views
  useEffect(() => {
    if (view !== "pool" && view !== "my" && view !== "callbacks") {
      setActiveFeedbackLeadId(null);
    }
  }, [view]);

  // ---------------------------------------------------------------------------
  // Computed
  // ---------------------------------------------------------------------------
  const activeFeedbackLead = useMemo(() => {
    if (!activeFeedbackLeadId) {
      return null;
    }
    return (
      sortedLeads.find((lead) => lead.id === activeFeedbackLeadId) ??
      leads.find((lead) => lead.id === activeFeedbackLeadId) ??
      (selectedLead?.id === activeFeedbackLeadId ? selectedLead : null)
    );
  }, [activeFeedbackLeadId, leads, selectedLead, sortedLeads]);

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------
  const submitFeedback = useCallback(
    async (event: FormEvent<HTMLFormElement>, leadId?: string) => {
      event.preventDefault();
      if (!token) return;
      const targetLeadId = leadId ?? activeFeedbackLead?.id;
      if (!targetLeadId) return;

      const payload = {
        callOutcome: feedbackOutcome,
        notes: feedbackNotes,
        followUpDate:
          callbackQueueStatuses.includes(feedbackOutcome) && feedbackFollowUp
            ? new Date(feedbackFollowUp).toISOString()
            : undefined,
        nextAction: feedbackAction
      };

      await run(() => leadsApi.submitFeedback(token, targetLeadId, payload), {
        successMessage: "Feedback submitted.",
        fallbackError: "Failed to submit feedback.",
        onSuccess: (result) => {
          setSelectedLead?.(result.lead);
          setLeads((current) =>
            current.map((lead) => (lead.id === result.lead.id ? result.lead : lead))
          );
          closeFeedback();
          navigate("/leads/feedback");
        }
      });
    },
    [
      token,
      activeFeedbackLead,
      feedbackOutcome,
      feedbackNotes,
      feedbackFollowUp,
      feedbackAction,
      run,
      setSelectedLead,
      setLeads,
      closeFeedback,
      navigate
    ]
  );

  // ---------------------------------------------------------------------------
  // Return
  // ---------------------------------------------------------------------------
  return {
    // State
    activeFeedbackLeadId,
    feedbackOutcome,
    setFeedbackOutcome,
    feedbackNotes,
    setFeedbackNotes,
    feedbackFollowUp,
    setFeedbackFollowUp,
    feedbackAction,
    setFeedbackAction,

    // Computed
    activeFeedbackLead,

    // Actions
    openFeedback,
    closeFeedback,
    submitFeedback,
    populateFeedbackForm,
    resetFeedbackForm
  };
};
