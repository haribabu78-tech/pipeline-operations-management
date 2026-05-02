import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { initializeFirestore } from "../lib/firebase";
import { AsquareBooking, asquareBookingsApi } from "./asquare-bookings";
import {
  TelecallerIncentiveSlab,
  TelecallerMonthlyPerformanceRecord,
  TelecallerMonthlyPlanRecord,
  UserRecord
} from "./types";
import { listFirestoreUsers } from "./users-firestore";

const TELECALLER_MONTHLY_PLANS_COLLECTION = "telecallerMonthlyPlans";

const padMonth = (value: number): string => String(value).padStart(2, "0");

export const getCurrentMonthKey = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${padMonth(now.getMonth() + 1)}`;
};

export const normalizeMonthKey = (value?: string): string => {
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}$/.test(raw)) {
    return raw;
  }
  return getCurrentMonthKey();
};

const toOptionalString = (value: unknown): string | undefined => {
  const text = String(value ?? "").trim();
  return text ? text : undefined;
};

const toFiniteNumber = (value: unknown, fallback = 0): number => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
};

const sortSlabs = (slabs: TelecallerIncentiveSlab[]): TelecallerIncentiveSlab[] =>
  [...slabs].sort((left, right) => left.thresholdPercent - right.thresholdPercent);

const sanitizeSlab = (value: unknown): TelecallerIncentiveSlab | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const thresholdPercent = toFiniteNumber(record.thresholdPercent, Number.NaN);
  const perBookingAmount = toFiniteNumber(record.perBookingAmount, Number.NaN);
  const monthlyBonusAmount = toFiniteNumber(record.monthlyBonusAmount, Number.NaN);

  if (!Number.isFinite(thresholdPercent) || thresholdPercent <= 0) {
    return null;
  }
  if (!Number.isFinite(perBookingAmount) || perBookingAmount < 0) {
    return null;
  }
  if (!Number.isFinite(monthlyBonusAmount) || monthlyBonusAmount < 0) {
    return null;
  }

  return {
    thresholdPercent,
    perBookingAmount,
    monthlyBonusAmount
  };
};

const validateSlabs = (slabs: TelecallerIncentiveSlab[]): TelecallerIncentiveSlab[] => {
  const normalized = sortSlabs(slabs);
  if (normalized.some((slab) => slab.thresholdPercent <= 0)) {
    throw new Error("Slab threshold percent must be greater than zero.");
  }
  if (normalized.some((slab) => slab.perBookingAmount < 0 || slab.monthlyBonusAmount < 0)) {
    throw new Error("Slab payout amounts cannot be negative.");
  }

  const thresholds = new Set<number>();
  for (const slab of normalized) {
    if (thresholds.has(slab.thresholdPercent)) {
      throw new Error("Each slab threshold percent must be unique.");
    }
    thresholds.add(slab.thresholdPercent);
  }

  return normalized;
};

const mapPlanRecord = (id: string, data: Record<string, unknown>): TelecallerMonthlyPlanRecord => {
  const slabsRaw = Array.isArray(data.slabs) ? data.slabs : [];
  const slabs = validateSlabs(
    slabsRaw
      .map((item) => sanitizeSlab(item))
      .filter((item): item is TelecallerIncentiveSlab => Boolean(item))
  );

  return {
    id,
    telecallerId: String(data.telecallerId ?? ""),
    monthKey: normalizeMonthKey(String(data.monthKey ?? "")),
    targetAmount: Math.max(0, toFiniteNumber(data.targetAmount)),
    slabs,
    updatedAt: String(data.updatedAt ?? new Date().toISOString()),
    updatedBy: toOptionalString(data.updatedBy)
  };
};

const getMonthlyPlansCollection = () => {
  const firestore = initializeFirestore();
  if (!firestore) {
    return null;
  }
  return collection(firestore, TELECALLER_MONTHLY_PLANS_COLLECTION);
};

const buildPlanDocId = (telecallerId: string, monthKey: string): string => `${telecallerId}__${monthKey}`;

const toMonthKeyFromDate = (date: Date): string => `${date.getFullYear()}-${padMonth(date.getMonth() + 1)}`;

const toBookingPaymentDate = (booking: AsquareBooking): Date => {
  if (booking.paymentCompletedAt instanceof Date && !Number.isNaN(booking.paymentCompletedAt.getTime())) {
    return booking.paymentCompletedAt;
  }
  if (booking.createdAt instanceof Date && !Number.isNaN(booking.createdAt.getTime())) {
    return booking.createdAt;
  }
  const parsed = new Date(String(booking.paymentCompletedAt ?? booking.createdAt ?? ""));
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
};

const toTelecallerMap = (telecallers: UserRecord[]): Map<string, UserRecord> =>
  new Map(telecallers.map((telecaller) => [telecaller.id, telecaller]));

const calculatePerformance = (
  telecaller: UserRecord,
  monthKey: string,
  bookings: AsquareBooking[],
  plan: TelecallerMonthlyPlanRecord | null
): TelecallerMonthlyPerformanceRecord => {
  const sortedBookings = [...bookings].sort((left, right) => {
    const timeDiff = toBookingPaymentDate(left).getTime() - toBookingPaymentDate(right).getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return left.id.localeCompare(right.id);
  });

  const bookingCount = sortedBookings.length;
  const bookedAmount = sortedBookings.reduce((sum, booking) => sum + Math.max(0, Number(booking.finalAmount ?? 0)), 0);
  const targetAmount = Math.max(0, Number(plan?.targetAmount ?? 0));
  const slabs = plan ? validateSlabs(plan.slabs) : [];
  const hasPlan = Boolean(plan && targetAmount > 0);

  let cumulativeBookedAmount = 0;
  let highestReachedSlab: TelecallerIncentiveSlab | null = null;
  let perBookingIncentiveTotal = 0;

  for (const booking of sortedBookings) {
    cumulativeBookedAmount += Math.max(0, Number(booking.finalAmount ?? 0));
    if (!hasPlan) {
      continue;
    }

    const reachedSlab =
      slabs.filter((slab) => cumulativeBookedAmount >= targetAmount * (slab.thresholdPercent / 100)).at(-1) ?? null;
    if (reachedSlab) {
      highestReachedSlab = reachedSlab;
      perBookingIncentiveTotal += reachedSlab.perBookingAmount;
    }
  }

  const monthlyBonusTotal = highestReachedSlab?.monthlyBonusAmount ?? 0;
  const estimatedIncentiveTotal = perBookingIncentiveTotal + monthlyBonusTotal;

  return {
    telecallerId: telecaller.id,
    telecallerName: telecaller.name,
    monthKey,
    hasPlan,
    bookingCount,
    bookedAmount,
    targetAmount,
    achievementPercent: hasPlan ? (bookedAmount / targetAmount) * 100 : 0,
    highestReachedSlab,
    perBookingIncentiveTotal,
    monthlyBonusTotal,
    estimatedIncentiveTotal
  };
};

export const isFirestoreTelecallerPerformanceActive = (): boolean => Boolean(getMonthlyPlansCollection());

export const listFirestoreTelecallerMonthlyPlans = async (monthKey?: string): Promise<TelecallerMonthlyPlanRecord[]> => {
  const monthlyPlansCollection = getMonthlyPlansCollection();
  if (!monthlyPlansCollection) {
    return [];
  }

  const normalizedMonthKey = normalizeMonthKey(monthKey);
  const snapshot = await getDocs(query(monthlyPlansCollection, where("monthKey", "==", normalizedMonthKey)));
  return snapshot.docs
    .map((item) => mapPlanRecord(item.id, item.data() as Record<string, unknown>))
    .sort((left, right) => left.telecallerId.localeCompare(right.telecallerId));
};

export const getFirestoreTelecallerMonthlyPlan = async (
  telecallerId: string,
  monthKey?: string
): Promise<TelecallerMonthlyPlanRecord | null> => {
  const monthlyPlansCollection = getMonthlyPlansCollection();
  if (!monthlyPlansCollection) {
    return null;
  }

  const normalizedMonthKey = normalizeMonthKey(monthKey);
  const snapshot = await getDoc(doc(monthlyPlansCollection, buildPlanDocId(telecallerId, normalizedMonthKey)));
  if (!snapshot.exists()) {
    return null;
  }

  return mapPlanRecord(snapshot.id, snapshot.data() as Record<string, unknown>);
};

export const upsertFirestoreTelecallerMonthlyPlan = async (payload: {
  telecallerId: string;
  monthKey: string;
  targetAmount: number;
  slabs: TelecallerIncentiveSlab[];
  updatedBy?: string;
}): Promise<TelecallerMonthlyPlanRecord> => {
  const monthlyPlansCollection = getMonthlyPlansCollection();
  if (!monthlyPlansCollection) {
    throw new Error("Firestore telecaller performance is not configured.");
  }

  const telecallerId = String(payload.telecallerId ?? "").trim();
  if (!telecallerId) {
    throw new Error("Telecaller ID is required.");
  }

  const monthKey = normalizeMonthKey(payload.monthKey);
  const targetAmount = Math.max(0, Number(payload.targetAmount ?? 0));
  if (targetAmount <= 0) {
    throw new Error("Target amount must be greater than zero.");
  }

  const slabs = validateSlabs(payload.slabs);
  const updatedAt = new Date().toISOString();
  const documentId = buildPlanDocId(telecallerId, monthKey);
  const documentBody = {
    telecallerId,
    monthKey,
    targetAmount,
    slabs,
    updatedAt,
    updatedBy: toOptionalString(payload.updatedBy)
  };

  await setDoc(doc(monthlyPlansCollection, documentId), documentBody, { merge: true });
  return mapPlanRecord(documentId, documentBody);
};

export const listFirestoreTelecallerMonthlyPerformance = async (options?: {
  monthKey?: string;
  telecallerIds?: string[];
}): Promise<TelecallerMonthlyPerformanceRecord[]> => {
  const normalizedMonthKey = normalizeMonthKey(options?.monthKey);
  const telecallers = (await listFirestoreUsers({ role: "Telecaller" })).sort((left, right) => {
    const nameDiff = left.name.localeCompare(right.name);
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return left.id.localeCompare(right.id);
  });

  const filteredTelecallers =
    options?.telecallerIds && options.telecallerIds.length > 0
      ? telecallers.filter((telecaller) => options.telecallerIds?.includes(telecaller.id))
      : telecallers;

  const telecallerMap = toTelecallerMap(filteredTelecallers);
  const [plans, bookings] = await Promise.all([
    listFirestoreTelecallerMonthlyPlans(normalizedMonthKey),
    asquareBookingsApi.listAdminBookings()
  ]);

  const plansByTelecaller = new Map(plans.map((plan) => [plan.telecallerId, plan] as const));
  const bookingsByTelecaller = new Map<string, AsquareBooking[]>();

  bookings.forEach((booking) => {
    if (String(booking.paymentStatus ?? "").toLowerCase() !== "completed") {
      return;
    }

    const createdByAdminId = String(booking.createdByAdminId ?? "").trim();
    if (!createdByAdminId || !telecallerMap.has(createdByAdminId)) {
      return;
    }

    const paymentDate = toBookingPaymentDate(booking);
    if (Number.isNaN(paymentDate.getTime()) || toMonthKeyFromDate(paymentDate) !== normalizedMonthKey) {
      return;
    }

    const existing = bookingsByTelecaller.get(createdByAdminId) ?? [];
    existing.push(booking);
    bookingsByTelecaller.set(createdByAdminId, existing);
  });

  return filteredTelecallers
    .map((telecaller) =>
      calculatePerformance(
        telecaller,
        normalizedMonthKey,
        bookingsByTelecaller.get(telecaller.id) ?? [],
        plansByTelecaller.get(telecaller.id) ?? null
      )
    )
    .sort((left, right) => {
      const amountDiff = right.bookedAmount - left.bookedAmount;
      if (amountDiff !== 0) {
        return amountDiff;
      }
      const incentiveDiff = right.estimatedIncentiveTotal - left.estimatedIncentiveTotal;
      if (incentiveDiff !== 0) {
        return incentiveDiff;
      }
      return left.telecallerName.localeCompare(right.telecallerName);
    });
};
