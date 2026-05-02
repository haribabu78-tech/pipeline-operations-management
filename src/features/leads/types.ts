import type { Role } from "../../api/types";

export type FeedbackOutcome = "Completed" | "Callback" | "NotInterested" | "NoAnswer";

export type LeadsView = "pool" | "my" | "feedback" | "callbacks" | "analytics" | "superfone";

export interface TelecallerPerformanceRow {
  telecallerId: string;
  telecallerName: string;
  assignedCustomers: number;
  feedbacksSubmitted: number;
  bookingCount: number;
  bookedAmount: number;
  hasPlan: boolean;
  targetAmount: number;
  achievementPercent: number;
  highestReachedSlabLabel: string;
  estimatedIncentiveTotal: number;
}
