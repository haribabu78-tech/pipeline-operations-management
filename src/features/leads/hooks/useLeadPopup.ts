import { useCallback, useEffect, useState } from "react";
import { leadsApi } from "../../../api/leads";
import { usersApi } from "../../../api/users";
import { LeadRecord, Role, UserRecord } from "../../../api/types";
import { useAsyncAction } from "../../shared/useAsyncAction";

interface UseLeadPopupParams {
  token: string | undefined;
  role: Role | undefined;
}

export const useLeadPopup = ({ token, role }: UseLeadPopupParams) => {
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const [popupLeadId, setPopupLeadId] = useState<string | null>(null);
  const [popupLead, setPopupLead] = useState<LeadRecord | null>(null);
  const [leadHistory, setLeadHistory] = useState<LeadRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loadingPopup, setLoadingPopup] = useState(false);
  const [assignTo, setAssignTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Async action runner
  // ---------------------------------------------------------------------------
  const run = useAsyncAction({
    setBusy: setLoadingPopup,
    setError,
    setSuccess: setSuccessMessage
  });

  // ---------------------------------------------------------------------------
  // Open / close
  // ---------------------------------------------------------------------------
  const openPopup = useCallback((leadId: string) => {
    setPopupLeadId(leadId);
    setPopupLead(null);
    setLeadHistory([]);
    setAssignTo("");
    setError(null);
    setSuccessMessage(null);
  }, []);

  const closePopup = useCallback(() => {
    setPopupLeadId(null);
    setPopupLead(null);
    setLeadHistory([]);
    setUsers([]);
    setAssignTo("");
    setError(null);
    setSuccessMessage(null);
  }, []);

  // ---------------------------------------------------------------------------
  // Fetch lead detail + history + users when popupLeadId changes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!popupLeadId || !token) {
      return;
    }

    let active = true;

    const loadPopupData = async () => {
      setLoadingPopup(true);
      setError(null);

      try {
        // Fetch lead detail
        const leadResult = await leadsApi.getById(token, popupLeadId);
        if (!active) return;

        setPopupLead(leadResult.lead);
        setAssignTo(leadResult.lead.assignedTo ?? "");

        // Fetch history by phone
        if (leadResult.lead.customerPhone) {
          try {
            const historyResult = await leadsApi.getLeadHistory(token, leadResult.lead.customerPhone);
            if (active) {
              setLeadHistory(historyResult.history);
            }
          } catch {
            if (active) {
              setLeadHistory([]);
            }
          }
        }

        // Fetch telecaller users for admin/owner assignment
        if (role === "Owner" || role === "Admin") {
          try {
            const usersResult = await usersApi.list(token);
            if (active) {
              setUsers(usersResult.users.filter((item) => item.role === "Telecaller"));
            }
          } catch {
            if (active) {
              setUsers([]);
            }
          }
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load lead details.");
        }
      } finally {
        if (active) {
          setLoadingPopup(false);
        }
      }
    };

    void loadPopupData();

    return () => {
      active = false;
    };
  }, [popupLeadId, token, role]);

  // ---------------------------------------------------------------------------
  // Assign action
  // ---------------------------------------------------------------------------
  const onAssignLead = useCallback(async () => {
    if (!token || !popupLeadId || !assignTo) return;

    await run(() => leadsApi.assign(token, popupLeadId, assignTo), {
      successMessage: "Lead reassigned.",
      fallbackError: "Failed to reassign lead.",
      onSuccess: (result) => {
        setPopupLead(result.lead);
      }
    });
  }, [token, popupLeadId, assignTo, run]);

  // ---------------------------------------------------------------------------
  // Return
  // ---------------------------------------------------------------------------
  return {
    // State
    popupLeadId,
    popupLead,
    leadHistory,
    users,
    loadingPopup,
    assignTo,
    setAssignTo,
    error,
    successMessage,

    // Actions
    openPopup,
    closePopup,
    onAssignLead
  };
};
