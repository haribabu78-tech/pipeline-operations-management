import { apiRequest } from "./client";
import { CallHistoryRecord, StaffInsightRecord } from "./types";
import {
  buildFirestoreCallHistory,
  buildFirestoreOperationsReport,
  buildFirestoreRevenueReport,
  buildFirestoreShiftSummaryReport,
  buildFirestoreStaffInsights,
  isFirestoreReportsActive
} from "./reports-firestore";

const querySuffix = (query?: { from?: string; to?: string }) => {
  const params = new URLSearchParams();
  if (query?.from) params.set("from", query.from);
  if (query?.to) params.set("to", query.to);
  const value = params.toString();
  return value ? `?${value}` : "";
};

export const reportsApi = {
  operations(token: string): Promise<{
    report: Record<string, unknown>;
  }> {
    if (isFirestoreReportsActive()) {
      return buildFirestoreOperationsReport(token).then((report) => ({ report: report as unknown as Record<string, unknown> }));
    }
    return apiRequest("/reports/operations", { method: "GET" }, { token });
  },
  revenue(token: string, query?: { from?: string; to?: string }): Promise<{ report: Record<string, unknown> }> {
    if (isFirestoreReportsActive()) {
      return buildFirestoreRevenueReport(query).then((report) => ({ report: report as unknown as Record<string, unknown> }));
    }
    return apiRequest(`/reports/revenue${querySuffix(query)}`, { method: "GET" }, { token });
  },
  shifts(token: string, query?: { from?: string; to?: string }): Promise<{ report: Record<string, unknown> }> {
    if (isFirestoreReportsActive()) {
      return buildFirestoreShiftSummaryReport(token, query).then((report) => ({ report: report as unknown as Record<string, unknown> }));
    }
    return apiRequest(`/reports/shifts${querySuffix(query)}`, { method: "GET" }, { token });
  },
  callHistory(
    token: string,
    query?: {
      from?: string;
      to?: string;
      type?: "Incoming" | "Outgoing" | "Missed";
      staffId?: string;
      q?: string;
      limit?: number;
      cursor?: string;
    }
  ): Promise<{ records: CallHistoryRecord[]; nextCursor?: string }> {
    if (isFirestoreReportsActive()) {
      return buildFirestoreCallHistory(query);
    }
    const params = new URLSearchParams();
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    if (query?.type) params.set("type", query.type);
    if (query?.staffId) params.set("staffId", query.staffId);
    if (query?.q) params.set("q", query.q);
    if (typeof query?.limit === "number") params.set("limit", String(query.limit));
    if (query?.cursor) params.set("cursor", query.cursor);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest(`/reports/call-history${suffix}`, { method: "GET" }, { token });
  },
  insights(
    token: string,
    query?: { from?: string; to?: string; staffId?: string }
  ): Promise<{
    summary: {
      outgoingCalls: number;
      incomingCalls: number;
      connectedCalls: number;
      missedCalls: number;
      totalDurationSeconds: number;
      uniqueCustomers: number;
      noAnswerCalls: number;
    };
    staffInsights: StaffInsightRecord[];
  }> {
    if (isFirestoreReportsActive()) {
      return buildFirestoreStaffInsights(query);
    }
    const params = new URLSearchParams();
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    if (query?.staffId) params.set("staffId", query.staffId);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest(`/reports/insights${suffix}`, { method: "GET" }, { token });
  }
};
