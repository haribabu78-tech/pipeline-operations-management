import { apiRequest } from "./client";
import {
  endFirestoreShift,
  endFirestoreShiftBreak,
  isFirestoreShiftsActive,
  listFirestoreShifts,
  reportFirestoreShifts,
  startFirestoreShift,
  startFirestoreShiftBreak
} from "./shifts-firestore";
import { Role } from "./types";

export interface ShiftRecord {
  id: string;
  userId: string;
  role: "Telecaller" | "Cashier" | "TrackMarshall";
  shiftDate: string;
  startTime: string;
  endTime?: string;
  totalActiveHours?: number;
  breaks: Array<{ breakStart: string; breakEnd?: string }>;
}

const buildShiftQuery = (query?: {
  from?: string;
  to?: string;
  role?: Role;
  userId?: string;
  activeOnly?: boolean;
}) => {
  const params = new URLSearchParams();
  if (query?.from) params.set("from", query.from);
  if (query?.to) params.set("to", query.to);
  if (query?.role) params.set("role", query.role);
  if (query?.userId) params.set("userId", query.userId);
  if (typeof query?.activeOnly === "boolean") params.set("activeOnly", String(query.activeOnly));
  const value = params.toString();
  return value ? `?${value}` : "";
};

export const shiftsApi = {
  list(
    token: string,
    query?: {
      from?: string;
      to?: string;
      role?: Role;
      userId?: string;
      activeOnly?: boolean;
    }
  ): Promise<{ shifts: ShiftRecord[] }> {
    if (isFirestoreShiftsActive()) {
      return listFirestoreShifts(token, query).then((shifts) => ({ shifts }));
    }

    return apiRequest(`/shifts${buildShiftQuery(query)}`, { method: "GET" }, { token });
  },
  start(token: string, role: "Telecaller" | "Cashier" | "TrackMarshall"): Promise<{ shift: ShiftRecord }> {
    if (isFirestoreShiftsActive()) {
      return startFirestoreShift(token, role).then((shift) => ({ shift }));
    }

    return apiRequest(
      "/shifts/start",
      {
        method: "POST",
        body: JSON.stringify({ role })
      },
      { token }
    );
  },
  startBreak(token: string): Promise<{ shift: ShiftRecord }> {
    if (isFirestoreShiftsActive()) {
      return startFirestoreShiftBreak(token).then((shift) => ({ shift }));
    }

    return apiRequest("/shifts/break/start", { method: "POST" }, { token });
  },
  endBreak(token: string): Promise<{ shift: ShiftRecord }> {
    if (isFirestoreShiftsActive()) {
      return endFirestoreShiftBreak(token).then((shift) => ({ shift }));
    }

    return apiRequest("/shifts/break/end", { method: "POST" }, { token });
  },
  end(token: string): Promise<{ shift: ShiftRecord }> {
    if (isFirestoreShiftsActive()) {
      return endFirestoreShift(token).then((shift) => ({ shift }));
    }

    return apiRequest("/shifts/end", { method: "POST" }, { token });
  },
  report(token: string, userId: string): Promise<{ shifts: ShiftRecord[] }> {
    if (isFirestoreShiftsActive()) {
      return reportFirestoreShifts(token, userId).then((shifts) => ({ shifts }));
    }

    return apiRequest(`/shifts/report/${userId}`, { method: "GET" }, { token });
  }
};
