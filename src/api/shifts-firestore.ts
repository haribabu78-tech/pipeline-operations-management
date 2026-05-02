import { addDoc, collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { initializeFirestore } from "../lib/firebase";
import { getFirestoreSessionUser, isPrivilegedRole } from "./firestore-session";
import type { ShiftRecord } from "./shifts";
import type { Role } from "./types";

const SHIFTS_COLLECTION = "shifts";
const USE_FIRESTORE_SHIFTS = import.meta.env.VITE_USE_FIRESTORE_SHIFTS !== "false";
const VALID_SHIFT_ROLES: ShiftRecord["role"][] = ["Telecaller", "Cashier", "TrackMarshall"];

const nowIso = (): string => new Date().toISOString();

const toLocalDate = (value: Date): string => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const toOptionalTimestamp = (value: unknown): string | undefined => {
  const text = String(value ?? "").trim();
  if (!text) {
    return undefined;
  }
  const normalized = text.toLowerCase();
  if (normalized === "null" || normalized === "undefined" || normalized === "none" || normalized === "-") {
    return undefined;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return parsed.toISOString();
};

const toTimestamp = (value: unknown, fallback: string): string => {
  const text = String(value ?? "").trim();
  if (!text) {
    return fallback;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    return fallback;
  }
  return parsed.toISOString();
};

const isShiftRole = (value: unknown): value is ShiftRecord["role"] =>
  typeof value === "string" && VALID_SHIFT_ROLES.includes(value as ShiftRecord["role"]);

const parseBreaks = (value: unknown): ShiftRecord["breaks"] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const rows: ShiftRecord["breaks"] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const row = item as Record<string, unknown>;
    const breakStart = toOptionalTimestamp(row.breakStart);
    if (!breakStart) {
      continue;
    }
    rows.push({
      breakStart,
      breakEnd: toOptionalTimestamp(row.breakEnd)
    });
  }
  return rows;
};

const toNonNegativeHours = (value: number): number => Number(Math.max(0, value).toFixed(2));

const computeTotalActiveHours = (
  startTime: string,
  endTime: string,
  breaks: ShiftRecord["breaks"]
): number => {
  const start = new Date(startTime).getTime();
  const end = new Date(endTime).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    return 0;
  }

  const breakDurationMs = breaks.reduce((sum, item) => {
    if (!item.breakEnd) {
      return sum;
    }
    const breakStart = new Date(item.breakStart).getTime();
    const breakEnd = new Date(item.breakEnd).getTime();
    if (Number.isNaN(breakStart) || Number.isNaN(breakEnd) || breakEnd <= breakStart) {
      return sum;
    }
    return sum + (breakEnd - breakStart);
  }, 0);

  const activeMs = Math.max(0, end - start - breakDurationMs);
  return toNonNegativeHours(activeMs / (1000 * 60 * 60));
};

const normalizeRoleFilter = (role?: Role): ShiftRecord["role"] | undefined =>
  isShiftRole(role) ? role : undefined;

const mapShiftRecord = (id: string, data: Record<string, unknown>): ShiftRecord => {
  const startTime = toTimestamp(data.startTime, nowIso());
  const endTime = toOptionalTimestamp(data.endTime);
  const breaks = parseBreaks(data.breaks);

  return {
    id,
    userId: String(data.userId ?? ""),
    role: isShiftRole(data.role) ? data.role : "Telecaller",
    shiftDate: String(data.shiftDate ?? toLocalDate(new Date(startTime))),
    startTime,
    endTime,
    totalActiveHours:
      typeof data.totalActiveHours === "number" && Number.isFinite(data.totalActiveHours)
        ? toNonNegativeHours(data.totalActiveHours)
        : endTime
        ? computeTotalActiveHours(startTime, endTime, breaks)
        : undefined,
    breaks
  };
};

const getShiftsCollection = () => {
  if (!USE_FIRESTORE_SHIFTS) {
    return null;
  }
  const firestore = initializeFirestore();
  if (!firestore) {
    return null;
  }
  return collection(firestore, SHIFTS_COLLECTION);
};

const sortShiftsDesc = (rows: ShiftRecord[]): ShiftRecord[] =>
  [...rows].sort((left, right) => {
    if (left.startTime === right.startTime) {
      return right.id.localeCompare(left.id);
    }
    return right.startTime.localeCompare(left.startTime);
  });

const getLatestActiveShiftForUser = async (
  userId: string
): Promise<{ id: string; shift: ShiftRecord } | null> => {
  const shiftsCollection = getShiftsCollection();
  if (!shiftsCollection) {
    throw new Error("Firestore shifts is not configured.");
  }

  const snapshot = await getDocs(shiftsCollection);
  const active = snapshot.docs
    .map((row) => ({ id: row.id, shift: mapShiftRecord(row.id, row.data() as Record<string, unknown>) }))
    .filter((row) => row.shift.userId === userId && !row.shift.endTime)
    .sort((left, right) => right.shift.startTime.localeCompare(left.shift.startTime));
  return active[0] ?? null;
};

export const isFirestoreShiftsActive = (): boolean => Boolean(getShiftsCollection());

export const listFirestoreShifts = async (
  token: string,
  query?: {
    from?: string;
    to?: string;
    role?: Role;
    userId?: string;
    activeOnly?: boolean;
  }
): Promise<ShiftRecord[]> => {
  const shiftsCollection = getShiftsCollection();
  if (!shiftsCollection) {
    throw new Error("Firestore shifts is not configured.");
  }

  const sessionUser = await getFirestoreSessionUser(token);
  const privileged = isPrivilegedRole(sessionUser.role);
  const requestedUserId = query?.userId?.trim();
  if (!privileged && requestedUserId && requestedUserId !== sessionUser.id) {
    throw new Error("You are not allowed to view other users' shifts.");
  }

  const normalizedRole = normalizeRoleFilter(query?.role);
  const effectiveUserId = requestedUserId || (privileged ? undefined : sessionUser.id);
  const from = query?.from?.trim();
  const to = query?.to?.trim();

  const snapshot = await getDocs(shiftsCollection);
  const shifts = snapshot.docs.map((row) => mapShiftRecord(row.id, row.data() as Record<string, unknown>));
  const filtered = shifts.filter((shift) => {
    if (effectiveUserId && shift.userId !== effectiveUserId) {
      return false;
    }
    if (normalizedRole && shift.role !== normalizedRole) {
      return false;
    }
    if (from && shift.shiftDate < from) {
      return false;
    }
    if (to && shift.shiftDate > to) {
      return false;
    }
    if (typeof query?.activeOnly === "boolean") {
      const isActive = !shift.endTime;
      if (query.activeOnly !== isActive) {
        return false;
      }
    }
    return true;
  });

  return sortShiftsDesc(filtered);
};

export const startFirestoreShift = async (
  token: string,
  role: ShiftRecord["role"]
): Promise<ShiftRecord> => {
  const shiftsCollection = getShiftsCollection();
  if (!shiftsCollection) {
    throw new Error("Firestore shifts is not configured.");
  }

  const sessionUser = await getFirestoreSessionUser(token);
  if (!isShiftRole(sessionUser.role)) {
    throw new Error("Only Telecaller, Cashier, and Track Marshall can start shifts.");
  }
  if (!isShiftRole(role)) {
    throw new Error("Invalid shift role.");
  }
  if (role !== sessionUser.role) {
    throw new Error("Shift role must match your account role.");
  }

  const activeShift = await getLatestActiveShiftForUser(sessionUser.id);
  if (activeShift) {
    throw new Error("You already have an active shift.");
  }

  const startTime = nowIso();
  const shiftDate = toLocalDate(new Date(startTime));
  const payload = {
    userId: sessionUser.id,
    role: sessionUser.role,
    shiftDate,
    startTime,
    breaks: [] as ShiftRecord["breaks"],
    createdAt: startTime,
    updatedAt: startTime
  };

  const created = await addDoc(shiftsCollection, payload);
  return {
    id: created.id,
    userId: payload.userId,
    role: payload.role,
    shiftDate: payload.shiftDate,
    startTime: payload.startTime,
    breaks: payload.breaks
  };
};

export const startFirestoreShiftBreak = async (token: string): Promise<ShiftRecord> => {
  const shiftsCollection = getShiftsCollection();
  if (!shiftsCollection) {
    throw new Error("Firestore shifts is not configured.");
  }

  const sessionUser = await getFirestoreSessionUser(token);
  const active = await getLatestActiveShiftForUser(sessionUser.id);
  if (!active) {
    throw new Error("No active shift found.");
  }

  const openBreak = [...active.shift.breaks].reverse().find((item) => !item.breakEnd);
  if (openBreak) {
    throw new Error("Break already started.");
  }

  const breakStart = nowIso();
  const nextBreaks = [...active.shift.breaks, { breakStart }];
  await updateDoc(doc(shiftsCollection, active.id), {
    breaks: nextBreaks,
    updatedAt: breakStart
  });

  return {
    ...active.shift,
    breaks: nextBreaks
  };
};

export const endFirestoreShiftBreak = async (token: string): Promise<ShiftRecord> => {
  const shiftsCollection = getShiftsCollection();
  if (!shiftsCollection) {
    throw new Error("Firestore shifts is not configured.");
  }

  const sessionUser = await getFirestoreSessionUser(token);
  const active = await getLatestActiveShiftForUser(sessionUser.id);
  if (!active) {
    throw new Error("No active shift found.");
  }

  const breakEnd = nowIso();
  let hasOpenBreak = false;
  const nextBreaks = active.shift.breaks.map((item) => {
    if (item.breakEnd || hasOpenBreak) {
      return item;
    }
    hasOpenBreak = true;
    return { ...item, breakEnd };
  });

  if (!hasOpenBreak) {
    throw new Error("No active break found.");
  }

  await updateDoc(doc(shiftsCollection, active.id), {
    breaks: nextBreaks,
    updatedAt: breakEnd
  });

  return {
    ...active.shift,
    breaks: nextBreaks
  };
};

export const endFirestoreShift = async (token: string): Promise<ShiftRecord> => {
  const shiftsCollection = getShiftsCollection();
  if (!shiftsCollection) {
    throw new Error("Firestore shifts is not configured.");
  }

  const sessionUser = await getFirestoreSessionUser(token);
  const active = await getLatestActiveShiftForUser(sessionUser.id);
  if (!active) {
    throw new Error("No active shift found.");
  }

  const endTime = nowIso();
  const normalizedBreaks = active.shift.breaks.map((item) => {
    if (item.breakEnd) {
      return item;
    }
    return {
      ...item,
      breakEnd: endTime
    };
  });
  const totalActiveHours = computeTotalActiveHours(active.shift.startTime, endTime, normalizedBreaks);

  await updateDoc(doc(shiftsCollection, active.id), {
    endTime,
    breaks: normalizedBreaks,
    totalActiveHours,
    updatedAt: endTime
  });

  return {
    ...active.shift,
    endTime,
    breaks: normalizedBreaks,
    totalActiveHours
  };
};

export const reportFirestoreShifts = async (token: string, userId: string): Promise<ShiftRecord[]> => {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error("User id is required.");
  }

  return listFirestoreShifts(token, { userId: normalizedUserId });
};
