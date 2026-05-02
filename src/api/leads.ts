import { apiRequest, fetchSuperfoneEvents, fetchSuperfoneInteraktStatus, toggleSuperfoneInterakt } from "./client";
import {
  assignFirestoreLead,
  autoAssignYesterdayBookingFeedbackLeads,
  claimFirestoreLead,
  createFirestoreLead,
  getFirestoreLeadById,
  getFirestoreLeadHistory,
  importLeadsIntoFirestore,
  isFirestoreLeadsActive,
  listFirestoreLeads,
  metricsFirestoreLeads,
  removeFirestoreLead,
  submitFirestoreLeadFeedback
} from "./leads-firestore";
import {
  LeadImportDraft,
  LeadImportResult,
  LeadRecord,
  SuperfoneEventQuery,
  SuperfoneInteraktControlsResponse,
  SuperfoneEventsResponse
} from "./types";
import { isFirestoreSuperfoneActive, listFirestoreSuperfoneEvents } from "./superfone-firestore";

const toSuperfoneResponse = async (query?: SuperfoneEventQuery): Promise<SuperfoneEventsResponse> => {
  const result = await listFirestoreSuperfoneEvents(query);
  return {
    ok: true,
    mode: "events",
    count: result.events.length,
    events: result.events,
    generated_at: new Date().toISOString()
  };
};

const getPreferredSuperfoneEventsResponse = async (query?: SuperfoneEventQuery): Promise<SuperfoneEventsResponse> => {
  if (!isFirestoreSuperfoneActive()) {
    return fetchSuperfoneEvents(query);
  }

  const firestoreResult = await toSuperfoneResponse(query);
  if (firestoreResult.events.length > 0) {
    return firestoreResult;
  }

  try {
    const webhookResult = await fetchSuperfoneEvents(query);
    if (webhookResult.events.length > 0) {
      return webhookResult;
    }
  } catch {
    // Keep Firestore-first behavior when webhook fallback is unavailable.
  }

  return firestoreResult;
};

export const leadsApi = {
  list(
    token: string,
    filter?: {
      status?: LeadRecord["status"];
      assignedTo?: string;
      limit?: number;
      cursor?: string;
    }
  ): Promise<{ leads: LeadRecord[]; nextCursor?: string }> {
    if (isFirestoreLeadsActive()) {
      return listFirestoreLeads(filter);
    }

    const params = new URLSearchParams();
    if (filter?.status) params.set("status", filter.status);
    if (filter?.assignedTo) params.set("assignedTo", filter.assignedTo);
    if (typeof filter?.limit === "number") params.set("limit", String(filter.limit));
    if (filter?.cursor) params.set("cursor", filter.cursor);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<{ leads: LeadRecord[]; nextCursor?: string }>(`/leads${suffix}`, { method: "GET" }, { token });
  },
  getById(token: string, leadId: string): Promise<{ lead: LeadRecord }> {
    if (isFirestoreLeadsActive()) {
      return getFirestoreLeadById(leadId).then((lead) => ({ lead }));
    }

    return apiRequest<{ lead: LeadRecord }>(`/leads/${leadId}`, { method: "GET" }, { token });
  },
  claim(token: string, leadId: string): Promise<{ lead: LeadRecord }> {
    if (isFirestoreLeadsActive()) {
      return claimFirestoreLead(token, leadId).then((lead) => ({ lead }));
    }

    return apiRequest<{ lead: LeadRecord }>(`/leads/${leadId}/claim`, { method: "POST" }, { token });
  },
  submitFeedback(
    token: string,
    leadId: string,
    payload: {
      callOutcome: "Completed" | "Callback" | "NotInterested" | "NoAnswer";
      notes: string;
      followUpDate?: string;
      nextAction?: string;
      starRating?: number;
    }
  ): Promise<{ lead: LeadRecord }> {
    if (isFirestoreLeadsActive()) {
      return submitFirestoreLeadFeedback(token, leadId, payload).then((lead) => ({ lead }));
    }

    return apiRequest<{ lead: LeadRecord }>(
      `/leads/${leadId}/feedback`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  assign(token: string, leadId: string, assignedTo: string): Promise<{ lead: LeadRecord }> {
    if (isFirestoreLeadsActive()) {
      return assignFirestoreLead(leadId, assignedTo).then((lead) => ({ lead }));
    }

    return apiRequest<{ lead: LeadRecord }>(
      `/leads/${leadId}/assign`,
      {
        method: "PUT",
        body: JSON.stringify({ assignedTo })
      },
      { token }
    );
  },
  metrics(token: string): Promise<{
    metrics: {
      total: number;
      byStatus: Record<string, number>;
      conversionRate: number;
      sourceBreakdown?: Record<string, number>;
    };
  }> {
    if (isFirestoreLeadsActive()) {
      return metricsFirestoreLeads().then((metrics) => ({ metrics }));
    }

    return apiRequest("/leads/metrics", { method: "GET" }, { token });
  },
  create(
    token: string,
    payload: {
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      source: string;
      assignedTo?: string;
    }
  ): Promise<{ lead: LeadRecord }> {
    if (isFirestoreLeadsActive()) {
      return createFirestoreLead(payload, token).then((lead) => ({ lead }));
    }

    return apiRequest(
      "/leads",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  remove(token: string, leadId: string): Promise<{ message: string }> {
    if (isFirestoreLeadsActive()) {
      return removeFirestoreLead(leadId).then(() => ({ message: "Lead deleted." }));
    }

    return apiRequest(`/leads/${leadId}`, { method: "DELETE" }, { token });
  },
  listSuperfoneEvents(token: string, query?: SuperfoneEventQuery): Promise<SuperfoneEventsResponse> {
    void token;
    return getPreferredSuperfoneEventsResponse(query);
  },
  async getSuperfoneDashboardData(
    token: string,
    query?: SuperfoneEventQuery
  ): Promise<{ events: SuperfoneEventsResponse; controls: SuperfoneInteraktControlsResponse }> {
    void token;
    const [events, controls] = await Promise.all([
      getPreferredSuperfoneEventsResponse(query),
      fetchSuperfoneInteraktStatus()
    ]);
    return { events, controls };
  },
  getSuperfoneInteraktControls(token: string): Promise<SuperfoneInteraktControlsResponse> {
    void token;
    return fetchSuperfoneInteraktStatus();
  },
  setSuperfoneInteraktEnabled(token: string, enabled: boolean): Promise<SuperfoneInteraktControlsResponse> {
    void token;
    return toggleSuperfoneInterakt(enabled);
  },
  async getLeadHistory(token: string, phone: string): Promise<{ history: LeadRecord[] }> {
    if (isFirestoreLeadsActive()) {
      return getFirestoreLeadHistory(phone).then((history) => ({ history }));
    }
    
    return apiRequest<{ history: LeadRecord[] }>(
      `/leads/history?phone=${encodeURIComponent(phone)}`,
      { method: "GET" },
      { token }
    );
  },
  async importFromWorkbook(token: string, rows: LeadImportDraft[]): Promise<LeadImportResult> {
    if (isFirestoreLeadsActive()) {
      return importLeadsIntoFirestore(token, rows);
    }

    const importedRows: LeadRecord[] = [];
    const skippedRows: LeadImportResult["skippedRows"] = [];

    for (const row of rows) {
      const customerName = row.customerName.trim();
      const customerPhone = row.customerPhone.trim();

      if (!customerName) {
        skippedRows.push({ sheetName: row.sheetName, rowNumber: row.rowNumber, reason: "Missing customer name." });
        continue;
      }
      if (!customerPhone) {
        skippedRows.push({ sheetName: row.sheetName, rowNumber: row.rowNumber, reason: "Missing customer phone." });
        continue;
      }

      const created = await apiRequest<{ lead: LeadRecord }>(
        "/leads",
        {
          method: "POST",
          body: JSON.stringify({
            customerName,
            customerPhone,
            customerEmail: row.customerEmail?.trim() || undefined,
            source: row.source?.trim() || `Excel:${row.sheetName}`
          })
        },
        { token }
      );

      let importedLead = created.lead;
      if (row.assignedTo?.trim()) {
        const assigned = await apiRequest<{ lead: LeadRecord }>(
          `/leads/${created.lead.id}/assign`,
          {
            method: "PUT",
            body: JSON.stringify({ assignedTo: row.assignedTo.trim() })
          },
          { token }
        );
        importedLead = assigned.lead;
      }

      importedRows.push(importedLead);
    }

    return {
      importedCount: importedRows.length,
      skippedCount: skippedRows.length,
      leads: importedRows,
      skippedRows
    };
  },
  async autoAssignYesterdayBookingFeedbackLeads(triggeredBy: string): Promise<{ count: number; alreadyDone: boolean }> {
    if (isFirestoreLeadsActive()) {
      return autoAssignYesterdayBookingFeedbackLeads(triggeredBy);
    }

    // HTTP API fallback - not implemented for non-Firestore mode
    return { count: 0, alreadyDone: true };
  }
};
