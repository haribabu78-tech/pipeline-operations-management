import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../auth/auth-context";
import { useLeadPopup } from "../hooks/useLeadPopup";
import { useAsyncAction } from "../../shared/useAsyncAction";
import { leadsApi } from "../../../api/leads";
import { LeadFeedbackForm } from "./LeadFeedbackForm";
import { LeadActivityTimeline } from "./LeadActivityTimeline";
import { PreviousInteractionCard } from "./PreviousInteractionCard";
import { SourceBadge } from "../../../components/ui/SourceBadge";
import { formatDateTime, toWhatsAppHref, resolveLeadStatusLabel, toDateTimeLocalValue } from "../helpers";
import type { FeedbackOutcome } from "../types";

interface LeadDetailPopupProps {
  leadId: string | null;
  onClose: () => void;
}

export const LeadDetailPopup = ({ leadId, onClose }: LeadDetailPopupProps) => {
  const { session } = useAuth();
  const token = session?.token;
  const role = session?.user.role;

  const {
    popupLead,
    leadHistory,
    users,
    loadingPopup,
    assignTo,
    setAssignTo,
    error,
    successMessage,
    openPopup,
    closePopup,
    onAssignLead
  } = useLeadPopup({ token, role });

  // ---------------------------------------------------------------------------
  // Feedback form local state
  // ---------------------------------------------------------------------------
  const [feedbackOutcome, setFeedbackOutcome] = useState<FeedbackOutcome>("Completed");
  const [feedbackNotes, setFeedbackNotes] = useState("");
  const [feedbackFollowUp, setFeedbackFollowUp] = useState("");
  const [feedbackAction, setFeedbackAction] = useState("");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const runFeedback = useAsyncAction({
    setBusy: setFeedbackBusy,
    setError: setFeedbackError,
    setSuccess: setFeedbackSuccess
  });

  // ---------------------------------------------------------------------------
  // Sync external leadId prop with hook state
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (leadId) {
      openPopup(leadId);
      // Reset feedback fields
      setFeedbackOutcome("Completed");
      setFeedbackNotes("");
      setFeedbackFollowUp("");
      setFeedbackAction("");
      setFeedbackError(null);
      setFeedbackSuccess(null);
    } else {
      closePopup();
    }
  }, [leadId, openPopup, closePopup]);

  // ---------------------------------------------------------------------------
  // Escape key listener
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!leadId) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [leadId, onClose]);

  // ---------------------------------------------------------------------------
  // Feedback submit handler
  // ---------------------------------------------------------------------------
  const handleFeedbackSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !leadId) return;

    await runFeedback(
      () =>
        leadsApi.submitFeedback(token, leadId, {
          callOutcome: feedbackOutcome,
          notes: feedbackNotes,
          followUpDate: feedbackFollowUp || undefined,
          nextAction: feedbackAction || undefined
        }),
      {
        successMessage: "Feedback submitted.",
        fallbackError: "Failed to submit feedback.",
        onSuccess: () => {
          onClose();
        }
      }
    );
  };

  // ---------------------------------------------------------------------------
  // Render nothing when closed
  // ---------------------------------------------------------------------------
  if (!leadId) return null;

  // ---------------------------------------------------------------------------
  // Loading state
  // ---------------------------------------------------------------------------
  if (loadingPopup) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl rounded-2xl border border-border bg-surface p-8 text-center shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-accent" />
            <p className="text-sm text-muted">Loading lead details...</p>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Error state (no lead loaded)
  // ---------------------------------------------------------------------------
  if (!popupLead) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl rounded-2xl border border-border bg-surface p-8 text-center shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-sm text-danger">{error || "Lead not found."}</p>
          <button
            onClick={onClose}
            className="mt-4 rounded-lg border border-border bg-panel px-4 py-2 text-sm font-semibold text-text"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Main content
  // ---------------------------------------------------------------------------
  const whatsappHref = toWhatsAppHref(popupLead.customerPhone);
  const isOwnerOrAdmin = role === "Owner" || role === "Admin";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 py-8 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-2xl border border-border bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel hover:text-text"
          aria-label="Close"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <div className="space-y-6 p-6">
          {/* ----------------------------------------------------------------- */}
          {/* (a) Header */}
          {/* ----------------------------------------------------------------- */}
          <div className="pr-8">
            <h2 className="font-display text-xl font-bold text-text">
              {popupLead.customerName}
            </h2>
            <p className="text-sm text-muted">{popupLead.customerPhone}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <SourceBadge source={popupLead.source} />
              <span className="inline-flex rounded-md border border-border bg-panel px-2 py-0.5 text-xs font-semibold text-text">
                {resolveLeadStatusLabel(popupLead)}
              </span>
            </div>
          </div>

          {/* ----------------------------------------------------------------- */}
          {/* (b) Contact actions */}
          {/* ----------------------------------------------------------------- */}
          <div className="flex flex-wrap gap-2">
            <a
              href={`tel:${popupLead.customerPhone}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-sm font-semibold text-accent transition-colors hover:bg-accent/20"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
              </svg>
              Call
            </a>
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-success/40 bg-success/10 px-3 py-1.5 text-sm font-semibold text-success transition-colors hover:bg-success/20"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
                  <path d="M12 0C5.373 0 0 5.373 0 12c0 2.126.553 4.12 1.52 5.856L0 24l6.335-1.652A11.94 11.94 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.82a9.78 9.78 0 01-5.24-1.517l-.376-.224-3.898 1.021 1.04-3.796-.245-.39A9.787 9.787 0 012.18 12 9.82 9.82 0 0112 2.18 9.82 9.82 0 0121.82 12 9.82 9.82 0 0112 21.82z" />
                </svg>
                WhatsApp
              </a>
            )}
          </div>

          {/* ----------------------------------------------------------------- */}
          {/* (c) Previous interaction card */}
          {/* ----------------------------------------------------------------- */}
          {leadHistory.length > 0 && (
            <PreviousInteractionCard history={leadHistory} currentLeadId={popupLead.id} />
          )}

          {/* ----------------------------------------------------------------- */}
          {/* (d) Lead snapshot */}
          {/* ----------------------------------------------------------------- */}
          <div className="rounded-xl border border-border bg-panel p-4">
            <h3 className="mb-3 font-display text-lg font-semibold text-text">Lead Snapshot</h3>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Customer Name</dt>
                <dd className="mt-0.5 font-medium text-text">{popupLead.customerName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Phone</dt>
                <dd className="mt-0.5 font-medium text-text">{popupLead.customerPhone}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Email</dt>
                <dd className="mt-0.5 font-medium text-text">{popupLead.customerEmail || "-"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Source</dt>
                <dd className="mt-0.5 font-medium text-text">{popupLead.source}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Status</dt>
                <dd className="mt-0.5 font-medium text-text">{resolveLeadStatusLabel(popupLead)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Assigned To</dt>
                <dd className="mt-0.5 font-medium text-text">{popupLead.assignedTo || "-"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Created At</dt>
                <dd className="mt-0.5 font-medium text-text">{formatDateTime(popupLead.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Last Updated</dt>
                <dd className="mt-0.5 font-medium text-text">{formatDateTime(popupLead.updatedAt)}</dd>
              </div>
            </dl>
          </div>

          {/* ----------------------------------------------------------------- */}
          {/* (e) Activity timeline */}
          {/* ----------------------------------------------------------------- */}
          <LeadActivityTimeline lead={popupLead} />

          {/* ----------------------------------------------------------------- */}
          {/* (f) Assignment section (Owner/Admin only) */}
          {/* ----------------------------------------------------------------- */}
          {isOwnerOrAdmin && (
            <div className="rounded-xl border border-border bg-panel p-4">
              <h3 className="mb-3 font-display text-lg font-semibold text-text">Reassign Lead</h3>
              <div className="flex flex-wrap items-end gap-3">
                <label className="grid flex-1 gap-1 text-xs font-semibold uppercase tracking-[0.07em] text-muted">
                  Telecaller
                  <select
                    className="ui-field min-h-10"
                    value={assignTo}
                    onChange={(e) => setAssignTo(e.target.value)}
                  >
                    <option value="">-- Select --</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!assignTo || loadingPopup}
                  onClick={onAssignLead}
                  className="rounded-lg border border-accent/45 bg-accent/10 px-4 py-2 text-sm font-semibold text-accent disabled:opacity-60"
                >
                  Assign
                </button>
              </div>
              {successMessage && (
                <p className="mt-2 text-xs font-medium text-success">{successMessage}</p>
              )}
            </div>
          )}

          {/* ----------------------------------------------------------------- */}
          {/* (g) Feedback form */}
          {/* ----------------------------------------------------------------- */}
          <div className="rounded-xl border border-border bg-panel p-4">
            <h3 className="mb-3 font-display text-lg font-semibold text-text">Submit Feedback</h3>
            {feedbackError && (
              <p className="mb-3 rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
                {feedbackError}
              </p>
            )}
            {feedbackSuccess && (
              <p className="mb-3 rounded-lg border border-success/35 bg-success/10 px-3 py-2 text-xs text-success">
                {feedbackSuccess}
              </p>
            )}
            <LeadFeedbackForm
              feedbackOutcome={feedbackOutcome}
              setFeedbackOutcome={setFeedbackOutcome}
              feedbackNotes={feedbackNotes}
              setFeedbackNotes={setFeedbackNotes}
              feedbackFollowUp={feedbackFollowUp}
              setFeedbackFollowUp={setFeedbackFollowUp}
              feedbackAction={feedbackAction}
              setFeedbackAction={setFeedbackAction}
              loading={feedbackBusy}
              showCloseAction={true}
              onClose={onClose}
              onSubmit={handleFeedbackSubmit}
            />
          </div>

          {/* ----------------------------------------------------------------- */}
          {/* Global error from hook */}
          {/* ----------------------------------------------------------------- */}
          {error && (
            <p className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
