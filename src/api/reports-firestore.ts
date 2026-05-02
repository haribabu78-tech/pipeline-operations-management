import { AsquareBooking, asquareBookingsApi } from "./asquare-bookings";
import { isFirestoreBillingActive, summarizeFirestoreBillingRevenue } from "./billing-firestore";
import { isFirestoreLeadsActive, metricsFirestoreLeads } from "./leads-firestore";
import { ShiftRecord } from "./shifts";
import { isFirestoreShiftsActive, listFirestoreShifts } from "./shifts-firestore";
import { buildFirestoreCallHistory, buildFirestoreStaffInsights, isFirestoreSuperfoneActive, listFirestoreSuperfoneEvents } from "./superfone-firestore";
import { listTrackMarshallShifts } from "./track-marshall-shifts-firestore";
import { OperationsReportRecord, RevenueReportRecord, ShiftSummaryReportRecord, TrackMarshallShiftRecord } from "./types";
import { listFirestoreUsers } from "./users-firestore";

const nowIso = (): string => new Date().toISOString();

const toNumber = (value: unknown, fallback = 0): number => {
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

const matchesIsoDateRange = (value: string | undefined, query?: { from?: string; to?: string }): boolean => {
  const iso = String(value ?? "").trim();
  if (!iso) {
    return false;
  }
  if (query?.from && iso < `${query.from}T00:00:00.000Z`) {
    return false;
  }
  if (query?.to && iso > `${query.to}T23:59:59.999Z`) {
    return false;
  }
  return true;
};

const paymentMethodKey = (value: unknown): string => {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) {
    return "Unknown";
  }
  if (normalized === "upi") return "UPI";
  if (normalized === "cash") return "Cash";
  if (normalized === "card") return "Card";
  if (normalized === "online" || normalized === "link" || normalized === "razorpay") return "Online";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
};

const addBreakdown = (target: Record<string, number>, source: Record<string, number>): Record<string, number> => {
  const next = { ...target };
  for (const [key, value] of Object.entries(source)) {
    next[key] = (next[key] ?? 0) + toNumber(value);
  }
  return next;
};

const toShiftHours = (shift: ShiftRecord): number => {
  if (typeof shift.totalActiveHours === "number" && Number.isFinite(shift.totalActiveHours)) {
    return shift.totalActiveHours;
  }
  if (!shift.endTime) {
    return Math.max(0, Number(((Date.now() - new Date(shift.startTime).getTime()) / (1000 * 60 * 60)).toFixed(2)));
  }
  return Math.max(0, Number(((new Date(shift.endTime).getTime() - new Date(shift.startTime).getTime()) / (1000 * 60 * 60)).toFixed(2)));
};

const toTrackMarshallHours = (shift: TrackMarshallShiftRecord): number => {
  if (typeof shift.totalActiveHours === "number" && Number.isFinite(shift.totalActiveHours)) {
    return shift.totalActiveHours;
  }
  const endMs = shift.logoutTime ? new Date(shift.logoutTime).getTime() : Date.now();
  return Math.max(0, Number(((endMs - new Date(shift.loginTime).getTime()) / (1000 * 60 * 60)).toFixed(2)));
};

const toPaidBookingRows = (bookings: AsquareBooking[], query?: { from?: string; to?: string }): AsquareBooking[] =>
  bookings.filter((booking) => {
    const paymentStatus = String(booking.paymentStatus ?? "").toLowerCase();
    if (paymentStatus !== "completed") {
      return false;
    }
    return matchesIsoDateRange(booking.createdAt?.toISOString?.() ?? "", query);
  });

const summarizeBookingsRevenue = (bookings: AsquareBooking[]): {
  bookingRevenue: number;
  bookingCount: number;
  paymentMethodBreakdown: Record<string, number>;
  refundsCount: number;
  refundsValue: number;
} => {
  const paymentMethodBreakdown = bookings.reduce<Record<string, number>>((accumulator, booking) => {
    const method = paymentMethodKey(booking.paymentMethod);
    accumulator[method] = (accumulator[method] ?? 0) + Number(booking.finalAmount ?? 0);
    return accumulator;
  }, {});

  const refunded = bookings.filter((booking) => String(booking.paymentStatus ?? "").toLowerCase() === "refunded");
  return {
    bookingRevenue: bookings.reduce((sum, booking) => sum + Number(booking.finalAmount ?? 0), 0),
    bookingCount: bookings.length,
    paymentMethodBreakdown,
    refundsCount: refunded.length,
    refundsValue: refunded.reduce((sum, booking) => sum + Number(booking.finalAmount ?? 0), 0)
  };
};

const readAsquareBookings = async (): Promise<AsquareBooking[]> => {
  try {
    return await asquareBookingsApi.listAdminBookings();
  } catch {
    return [];
  }
};

export const isFirestoreReportsActive = (): boolean =>
  isFirestoreSuperfoneActive() || isFirestoreBillingActive() || isFirestoreShiftsActive() || isFirestoreLeadsActive();

export const buildFirestoreOperationsReport = async (token: string): Promise<OperationsReportRecord> => {
  const [leadMetrics, superfoneResult, users, bookings, posSummary, trackMarshallShifts] = await Promise.all([
    isFirestoreLeadsActive()
      ? metricsFirestoreLeads()
      : Promise.resolve({ total: 0, byStatus: {}, conversionRate: 0, sourceBreakdown: {} }),
    isFirestoreSuperfoneActive()
      ? listFirestoreSuperfoneEvents({ limit: 500, from: new Date().toISOString().slice(0, 10) })
      : Promise.resolve({ events: [], stats: { total: 0, inbound: 0, outbound: 0, answered: 0, missed: 0 } }),
    listFirestoreUsers({ role: "Telecaller", status: "Active" }).catch(() => []),
    readAsquareBookings(),
    isFirestoreBillingActive()
      ? summarizeFirestoreBillingRevenue({ from: new Date().toISOString().slice(0, 10) })
      : Promise.resolve({
          totalRevenue: 0,
          totalTransactions: 0,
          averageTransactionValue: 0,
          paymentMethodBreakdown: {},
          refundsCount: 0,
          refundsValue: 0
        }),
    listTrackMarshallShifts().catch(() => [])
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const paidBookingsToday = toPaidBookingRows(bookings, { from: today, to: today });
  const bookingRevenueToday = paidBookingsToday.reduce((sum, booking) => sum + Number(booking.finalAmount ?? 0), 0);
  const activeTrackMarshallToday = trackMarshallShifts.filter((shift) => matchesIsoDateRange(shift.loginTime, { from: today, to: today }));

  const incomingCalls = superfoneResult.events.filter((e) => e.callDirection === "Incoming").length;
  const outgoingCalls = superfoneResult.events.filter((e) => e.callDirection === "Outgoing").length;
  const missedCalls = superfoneResult.events.filter((e) => e.disposition.toLowerCase().includes("miss")).length;

  return {
    generatedAt: nowIso(),
    totalCalls: superfoneResult.events.length,
    incomingCalls,
    outgoingCalls,
    missedCalls,
    totalTalkSeconds: superfoneResult.events.reduce((sum, event) => sum + Math.max(0, event.talkSeconds ?? event.durationSec ?? 0), 0),
    telecallerCount: users.length,
    bookingCount: paidBookingsToday.length,
    paidBookingCount: paidBookingsToday.length,
    totalRevenue: bookingRevenueToday + posSummary.totalRevenue,
    bookingRevenue: bookingRevenueToday,
    posRevenue: posSummary.totalRevenue,
    trackMarshallShiftCount: activeTrackMarshallToday.length,
    trackMarshallActiveHours: Number(activeTrackMarshallToday.reduce((sum, shift) => sum + toTrackMarshallHours(shift), 0).toFixed(2)),
    // Retain lead metrics in the object for downstream drilldowns without widening the typed contract.
    ...(leadMetrics.total > 0 ? { leadSummary: leadMetrics } : {})
  } as OperationsReportRecord;
};

export const buildFirestoreRevenueReport = async (query?: { from?: string; to?: string }): Promise<RevenueReportRecord> => {
  const [bookings, posSummary] = await Promise.all([
    readAsquareBookings(),
    isFirestoreBillingActive()
      ? summarizeFirestoreBillingRevenue(query)
      : Promise.resolve({
          totalRevenue: 0,
          totalTransactions: 0,
          averageTransactionValue: 0,
          paymentMethodBreakdown: {},
          refundsCount: 0,
          refundsValue: 0
        })
  ]);

  const paidBookings = toPaidBookingRows(bookings, query);
  const bookingSummary = summarizeBookingsRevenue(paidBookings);
  const totalRevenue = bookingSummary.bookingRevenue + posSummary.totalRevenue;
  const totalTransactions = bookingSummary.bookingCount + posSummary.totalTransactions;

  return {
    generatedAt: nowIso(),
    totalRevenue,
    bookingRevenue: bookingSummary.bookingRevenue,
    posRevenue: posSummary.totalRevenue,
    totalTransactions,
    averageTransactionValue: totalTransactions > 0 ? totalRevenue / totalTransactions : 0,
    paymentMethodBreakdown: addBreakdown(posSummary.paymentMethodBreakdown, bookingSummary.paymentMethodBreakdown),
    refundsCount: posSummary.refundsCount + bookingSummary.refundsCount,
    refundsValue: posSummary.refundsValue + bookingSummary.refundsValue
  };
};

export const buildFirestoreShiftSummaryReport = async (
  token: string,
  query?: { from?: string; to?: string }
): Promise<ShiftSummaryReportRecord> => {
  const [standardShifts, trackMarshallShifts] = await Promise.all([
    isFirestoreShiftsActive() ? listFirestoreShifts(token, query) : Promise.resolve([]),
    listTrackMarshallShifts().catch(() => [])
  ]);

  const filteredTrackMarshall = trackMarshallShifts.filter((shift) => matchesIsoDateRange(shift.loginTime, query));
  const byRole = standardShifts.reduce<Record<string, number>>((accumulator, shift) => {
    accumulator[shift.role] = (accumulator[shift.role] ?? 0) + 1;
    return accumulator;
  }, {});
  byRole.TrackMarshall = (byRole.TrackMarshall ?? 0) + filteredTrackMarshall.length;

  return {
    generatedAt: nowIso(),
    totalShiftCount: standardShifts.length + filteredTrackMarshall.length,
    totalActiveHours: Number(
      (
        standardShifts.reduce((sum, shift) => sum + toShiftHours(shift), 0) +
        filteredTrackMarshall.reduce((sum, shift) => sum + toTrackMarshallHours(shift), 0)
      ).toFixed(2)
    ),
    byRole,
    trackMarshallShiftCount: filteredTrackMarshall.length,
    trackMarshallActiveHours: Number(filteredTrackMarshall.reduce((sum, shift) => sum + toTrackMarshallHours(shift), 0).toFixed(2)),
    shifts: standardShifts.map((shift) => ({
      id: shift.id,
      userId: shift.userId,
      role: shift.role,
      startTime: shift.startTime,
      endTime: shift.endTime,
      totalActiveHours: toShiftHours(shift)
    })),
    trackMarshallShifts: filteredTrackMarshall
  };
};

export { buildFirestoreCallHistory, buildFirestoreStaffInsights };
