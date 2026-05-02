import type { LeadStatus, Role } from "../../api/types";
import type { LeadsView } from "./types";

export const leadStatuses: LeadStatus[] = ["Pending", "Assigned", "Completed", "Callback", "NotInterested", "NoAnswer"];

export const feedbackSubmittedStatuses: LeadStatus[] = ["Completed", "Callback", "NotInterested", "NoAnswer"];

export const callbackQueueStatuses: LeadStatus[] = ["Callback", "NoAnswer"];

export const LEADS_PAGE_SIZE = 100;

export const leadsTitle: Record<LeadsView, string> = {
  pool: "Lead Pool",
  my: "My Leads",
  feedback: "Call Feedback",
  callbacks: "Callback Queue",
  analytics: "Lead Analytics",
  superfone: "Superfone Management"
};

export const leadsSubtitle: Record<LeadsView, string> = {
  pool: "Monitor pending leads and claim work quickly.",
  my: "Manage assigned leads and update outcomes.",
  feedback: "Review every submitted call outcome with telecaller notes and timestamps.",
  callbacks: "Track follow-ups and close callback commitments.",
  analytics: "Status funnel, source mix, and conversion KPIs.",
  superfone: "Monitor live Superfone webhook events with real-time filters."
};

export const subnav = (role: Role | undefined) => {
  const base = [
    { label: "Lead Pool", to: "/leads/pool" },
    { label: "My Leads", to: "/leads/my" },
    { label: "Feedback", to: "/leads/feedback" },
    { label: "Callbacks", to: "/leads/callbacks" },
    { label: "Analytics", to: "/leads/analytics" },
    { label: "Superfone", to: "/leads/superfone" }
  ];

  if (role === "Telecaller") {
    return base.filter((item) => item.label !== "Analytics" && item.label !== "Superfone");
  }

  return base;
};
