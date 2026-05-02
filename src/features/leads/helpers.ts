import type { LeadRecord, LeadStatus } from "../../api/types";
import type { FeedbackOutcome } from "./types";
import { feedbackSubmittedStatuses, callbackQueueStatuses } from "./constants";

export const formatDateTime = (iso: string | undefined): string => {
  if (!iso) return "-";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "-";

  // Format to DD/MM/YYYY, hh:mm AM/PM
  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const year = parsed.getFullYear();

  let hours = parsed.getHours();
  const minutes = String(parsed.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  hours = hours ? hours : 12; // the hour '0' should be '12'
  const strHours = String(hours).padStart(2, "0");

  return `${day}/${month}/${year}, ${strHours}:${minutes} ${ampm} IST`;
};

export const formatCurrency = (value: number): string => `INR ${Math.round(value || 0).toLocaleString("en-IN")}`;

export const toDateTimeLocalValue = (iso: string | undefined): string => {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  const local = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

export const toDateInputValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const resolveFeedbackOutcomeLabel = (status: FeedbackOutcome): string => {
  if (status === "NotInterested") return "Not Interested";
  if (status === "NoAnswer") return "Not Answered";
  return status;
};

export const toWhatsAppHref = (phone: string | undefined): string | null => {
  const normalized = (phone ?? "").replace(/\D/g, "");
  if (!normalized) return null;
  return `https://wa.me/${normalized}`;
};

export const applySourceFilter = (items: LeadRecord[], sourceFilter: string | null): LeadRecord[] =>
  sourceFilter ? items.filter((lead) => lead.source.toLowerCase() === sourceFilter.toLowerCase()) : items;

export const hasSubmittedFeedback = (lead: LeadRecord): boolean =>
  Boolean(lead.feedbackSubmittedAt || lead.feedbackNotes || feedbackSubmittedStatuses.includes(lead.status));

export const isCallbackQueueLead = (lead: LeadRecord): boolean => callbackQueueStatuses.includes(lead.status);

export const getFeedbackTimestamp = (lead: LeadRecord): string | undefined => lead.feedbackSubmittedAt ?? lead.updatedAt;

export const resolveLeadStatusLabel = (lead: LeadRecord): string => {
  if (lead.status === "Pending") {
    return lead.assignedTo ? "Assigned" : "Not Assigned";
  }
  if (lead.status === "Assigned") {
    return "Assigned";
  }
  if (lead.status === "NotInterested") {
    return "Not Interested";
  }
  if (lead.status === "NoAnswer") {
    return "Not Answered";
  }
  return lead.status;
};

export const leadStatusSortRank = (lead: LeadRecord): number => {
  const statusLabel = resolveLeadStatusLabel(lead);
  if (statusLabel === "Not Assigned") return 0;
  if (statusLabel === "Assigned") return 1;
  if (statusLabel === "Completed") return 2;
  if (statusLabel === "Callback") return 3;
  if (statusLabel === "Not Interested") return 4;
  if (statusLabel === "Not Answered") return 5;
  return 6;
};

export const safeTimestamp = (value: string | undefined): number => {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
};

export const deriveLeadMetrics = (rows: LeadRecord[]): {
  total: number;
  byStatus: Record<string, number>;
  conversionRate: number;
  sourceBreakdown: Record<string, number>;
} => {
  const byStatus = rows.reduce<Record<string, number>>((accumulator, item) => {
    accumulator[item.status] = (accumulator[item.status] ?? 0) + 1;
    return accumulator;
  }, {});
  const sourceBreakdown = rows.reduce<Record<string, number>>((accumulator, item) => {
    accumulator[item.source] = (accumulator[item.source] ?? 0) + 1;
    return accumulator;
  }, {});

  return {
    total: rows.length,
    byStatus,
    conversionRate: rows.length > 0 ? (byStatus.Completed ?? 0) / rows.length : 0,
    sourceBreakdown
  };
};
