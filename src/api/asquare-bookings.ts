import { getAuth } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  limit,
  orderBy,
  query,
  setDoc
} from "firebase/firestore";
import { ensureFirebaseAuthForStorage } from "../lib/firebase-auth";
import { initializeFirebaseApp } from "../lib/firebase";

const INTERAKT_CONFIRM_FUNCTION_URL =
  "https://asia-south1-a-square-6720c.cloudfunctions.net/sendBookingConfirmationForUserBooking";
const INTERAKT_PAYMENT_LINK_FUNCTION_URL =
  "https://asia-south1-a-square-6720c.cloudfunctions.net/sendRazorpayPaymentLink";
const RESCHEDULE_NOTIFICATION_URL =
  "https://asia-south1-a-square-6720c.cloudfunctions.net/sendRescheduleNotification";
const PAYMENT_FAILED_NOTIFICATION_URL =
  "https://asia-south1-a-square-6720c.cloudfunctions.net/sendPaymentFailedNotification";

const ORDER_COUNTER_KEY = "pipeline_asquare_order_counter";
const DEFAULT_FIRESTORE_DATABASE_ID = "asquare-app-db";
const FIRESTORE_DATABASE_ID =
  (import.meta.env.VITE_ASQUARE_BOOKINGS_FIRESTORE_DATABASE_ID as string | undefined)?.trim() || DEFAULT_FIRESTORE_DATABASE_ID;

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled" | "no-show";
export type PaymentStatus = "pending" | "completed" | "failed" | "refunded";
export type CheckInStatus = "pending" | "completed" | "boarded";

export interface AsquareBookingActivity {
  id: string;
  apiId?: string;
  name: string;
  description?: string;
  basePrice?: number;
  category?: string;
  image?: string;
  duration?: number;
  available?: boolean;
  locationIds?: string[];
  availableDates?: string[];
  startDate?: string;
  endDate?: string;
  schedule?: Array<{
    locationId: string;
    startDate: string;
    endDate: string;
  }>;
}

export interface AsquareBookingItem {
  activity: AsquareBookingActivity;
  quantity: number;
  duration: number;
  date: string;
  timeSlot: string;
  price: number;
}

export interface AsquareBooking {
  id: string;
  userId: string;
  locationId: string;
  items: AsquareBookingItem[];
  totalAmount: number;
  discountAmount: number;
  finalAmount: number;
  paymentStatus: PaymentStatus;
  bookingStatus: BookingStatus;
  qrCode: string;
  createdAt: Date;
  sessionDate: Date;
  paymentCompletedAt?: Date;
  tires: number;
  paymentMethod?: string;
  paymentId?: string;
  razorpayOrderId?: string;
  razorpaySignature?: string;
  checkInStatus?: CheckInStatus;
  passengers?: Array<{
    name: string;
    weight: number;
    age?: number;
    gender?: "male" | "female" | "other";
  }>;
  createdByAdminId?: string;
  createdByAdminName?: string;
  createdByRole?: string;
  userDisplayName?: string;
  userPhone?: string;
  paymentLinkStatus?: string;
  [key: string]: unknown;
}

export interface AdminActor {
  id: string;
  name: string;
  role: string;
}

export interface CreatePendingBookingParams {
  userId: string;
  locationId: string;
  items: AsquareBookingItem[];
  totalAmount: number;
  discountAmount: number;
  finalAmount: number;
  paymentMethod: "link";
  mobile: string;
  name: string;
  email?: string;
  scheduleDate?: string;
  adminId?: string;
  adminName?: string;
  adminRole?: string;
}

export const ADMIN_LOCATIONS = [
  { id: "vizag", name: "Visakhapatnam" },
  { id: "kakinada", name: "Kakinada" },
  { id: "rajahmundry", name: "Rajahmundry" },
  { id: "srikakulam", name: "Srikakulam" }
] as const;

export const LOCATION_TO_BRANCH_ID: Record<string, string> = {
  vizag: "0",
  kakinada: "1",
  rajahmundry: "2",
  guntur: "3",
  vijayawada: "4",
  srikakulam: "0"
};

const getAsquareFirestore = () => {
  const app = initializeFirebaseApp();
  if (!app) {
    throw new Error("Firebase app is not configured.");
  }
  return getFirestore(app, FIRESTORE_DATABASE_ID);
};

const toDate = (value: unknown): Date => {
  if (value && typeof value === "object" && "toDate" in value) {
    const candidate = value as { toDate?: () => Date };
    if (typeof candidate.toDate === "function") {
      return candidate.toDate();
    }
  }
  if (value instanceof Date) {
    return value;
  }
  const parsed = new Date(String(value ?? ""));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

const toOptionalDate = (value: unknown): Date | undefined => {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  if (value && typeof value === "object" && "toDate" in value) {
    const candidate = value as { toDate?: () => Date };
    if (typeof candidate.toDate === "function") {
      return candidate.toDate();
    }
  }
  if (value instanceof Date) {
    return value;
  }
  const parsed = new Date(String(value ?? ""));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
};

const parseBooking = (raw: Record<string, unknown>): AsquareBooking => {
  return {
    ...(raw as unknown as AsquareBooking),
    id: String(raw.id ?? ""),
    userId: String(raw.userId ?? ""),
    locationId: String(raw.locationId ?? ""),
    createdAt: toDate(raw.createdAt),
    sessionDate: toDate(raw.sessionDate),
    paymentCompletedAt: toOptionalDate(raw.paymentCompletedAt)
  };
};

const normalizePhone = (phone: string): string => phone.replace(/\D/g, "").slice(-10);

const calculateTires = (amount: number): number => Math.floor(amount / 10);

const compactFirestoreValue = (value: unknown): unknown => {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if ("toDate" in value && typeof (value as { toDate?: () => Date }).toDate === "function") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(compactFirestoreValue).filter((entry) => entry !== undefined);
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .map(([key, entry]) => [key, compactFirestoreValue(entry)] as const)
    .filter(([, entry]) => entry !== undefined);
  return Object.fromEntries(entries);
};

const compactFirestoreDoc = <T extends Record<string, unknown>>(value: T): T =>
  compactFirestoreValue(value) as T;

const generateQRCode = (bookingId: string, userId: string): string => {
  return `ASQUARE-${bookingId.toUpperCase()}-${userId.slice(-4).toUpperCase()}`;
};

const generateOrderNumber = (): string => {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");

  const yy = now.getFullYear().toString().slice(-2);
  const mm = p(now.getMonth() + 1);
  const dd = p(now.getDate());
  const hh = p(now.getHours());
  const min = p(now.getMinutes());
  const ss = p(now.getSeconds());

  let counter = Number.parseInt(localStorage.getItem(ORDER_COUNTER_KEY) || "100", 10);
  counter = (counter + 1) % 1000;
  if (counter < 100) {
    counter = 100;
  }
  localStorage.setItem(ORDER_COUNTER_KEY, String(counter));

  return `ASG${yy}${mm}${dd}${hh}${min}${ss}${counter}`;
};

const isHelicopterItem = (item: AsquareBookingItem): boolean => {
  const name = String(item.activity?.name ?? "").toLowerCase();
  const category = String(item.activity?.category ?? "").toLowerCase();
  return name.includes("helicopter") || category.includes("helicopter");
};

const getIdTokenForCloudFunction = async (): Promise<string> => {
  const app = initializeFirebaseApp();
  if (!app) {
    throw new Error("Firebase app is not configured.");
  }

  const auth = getAuth(app);
  if (!auth.currentUser) {
    await ensureFirebaseAuthForStorage();
  }

  if (!auth.currentUser) {
    throw new Error("Not authenticated in Firebase.");
  }

  return auth.currentUser.getIdToken();
};

const matchesLocation = (activity: AsquareBookingActivity, locationId: string): boolean => {
  const branchId = LOCATION_TO_BRANCH_ID[locationId] ?? "0";
  if (Array.isArray(activity.locationIds) && activity.locationIds.length > 0) {
    const normalized = activity.locationIds.map((item) => String(item));
    return normalized.includes(branchId) || normalized.includes(locationId);
  }
  return true;
};

const matchesDate = (activity: AsquareBookingActivity, locationId: string, sessionDate: string): boolean => {
  const branchId = LOCATION_TO_BRANCH_ID[locationId] ?? "0";

  if (Array.isArray(activity.schedule) && activity.schedule.length > 0) {
    return activity.schedule.some((entry) => {
      if (String(entry.locationId) !== branchId) {
        return false;
      }
      const start = String(entry.startDate).split("T")[0];
      const end = String(entry.endDate).split("T")[0];
      return sessionDate >= start && sessionDate <= end;
    });
  }

  if (Array.isArray(activity.availableDates) && activity.availableDates.length > 0) {
    return activity.availableDates.includes(sessionDate);
  }

  if (activity.startDate && sessionDate < activity.startDate) {
    return false;
  }
  if (activity.endDate && sessionDate > activity.endDate) {
    return false;
  }

  return true;
};

const readActivities = async (): Promise<AsquareBookingActivity[]> => {
  const firestore = getAsquareFirestore();
  const snapshot = await getDocs(collection(firestore, "activities"));
  return snapshot.docs
    .map((record) => {
      const data = record.data() as Record<string, unknown>;
      return {
        id: String(data.id ?? record.id),
        apiId: typeof data.apiId === "string" ? data.apiId : undefined,
        name: String(data.name ?? "Activity"),
        description: typeof data.description === "string" ? data.description : undefined,
        basePrice: Number(data.basePrice ?? data.offerPrice ?? 0),
        category: typeof data.category === "string" ? data.category : undefined,
        image: typeof data.image === "string" ? data.image : undefined,
        duration: Number(data.duration ?? 15),
        available: data.available !== false,
        locationIds: Array.isArray(data.locationIds) ? data.locationIds.map((item) => String(item)) : undefined,
        availableDates: Array.isArray(data.availableDates) ? data.availableDates.map((item) => String(item)) : undefined,
        startDate: typeof data.startDate === "string" ? data.startDate : undefined,
        endDate: typeof data.endDate === "string" ? data.endDate : undefined,
        schedule: Array.isArray(data.schedule)
          ? data.schedule
              .map((entry) => {
                if (!entry || typeof entry !== "object") {
                  return null;
                }
                const row = entry as Record<string, unknown>;
                return {
                  locationId: String(row.locationId ?? ""),
                  startDate: String(row.startDate ?? ""),
                  endDate: String(row.endDate ?? "")
                };
              })
              .filter((entry): entry is { locationId: string; startDate: string; endDate: string } => Boolean(entry))
          : undefined
      } satisfies AsquareBookingActivity;
    })
    .filter((item) => Boolean(item.name));
};

const postCloudFunction = async (
  url: string,
  payload: Record<string, unknown>,
  requireAuth: boolean
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: string }> => {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json"
    };

    if (requireAuth) {
      const token = await getIdTokenForCloudFunction();
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok) {
      return {
        ok: false,
        data,
        error: String(data.message ?? `HTTP ${response.status}`)
      };
    }

    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Network error"
    };
  }
};

export const asquareBookingsApi = {
  async listAdminBookings(locationId?: string): Promise<AsquareBooking[]> {
    const firestore = getAsquareFirestore();
    const bookingsRef = collection(firestore, "bookings");
    const bookingQuery = query(bookingsRef, orderBy("createdAt", "desc"), limit(10000));
    const snapshot = await getDocs(bookingQuery);

    let bookings = snapshot.docs.map((record) => parseBooking(record.data() as Record<string, unknown>));
    if (locationId) {
      bookings = bookings.filter((booking) => booking.locationId === locationId);
    }

    return bookings;
  },

  async listBookableActivities(locationId: string, sessionDate: string): Promise<AsquareBookingActivity[]> {
    const activities = await readActivities();
    return activities
      .filter((activity) => activity.available !== false)
      .filter((activity) => isHelicopterItem({
        activity,
        quantity: 1,
        duration: activity.duration ?? 15,
        date: sessionDate,
        timeSlot: "Flexible",
        price: Number(activity.basePrice ?? 0)
      }))
      .filter((activity) => matchesLocation(activity, locationId))
      .filter((activity) => matchesDate(activity, locationId, sessionDate))
      .sort((left, right) => left.name.localeCompare(right.name));
  },

  async createPendingBooking(params: CreatePendingBookingParams): Promise<string> {
    const firestore = getAsquareFirestore();
    const orderNumber = generateOrderNumber();
    const sessionDate = params.scheduleDate || params.items[0]?.date || new Date().toISOString().split("T")[0];

    const booking: AsquareBooking = {
      id: orderNumber,
      userId: params.userId,
      locationId: params.locationId,
      items: params.items,
      totalAmount: params.totalAmount,
      discountAmount: params.discountAmount,
      finalAmount: params.finalAmount,
      paymentStatus: "pending",
      bookingStatus: "pending",
      qrCode: generateQRCode(orderNumber, params.userId),
      createdAt: new Date(),
      sessionDate: new Date(`${sessionDate}T00:00:00`),
      tires: calculateTires(params.finalAmount),
      paymentMethod: params.paymentMethod,
      createdByAdminId: params.adminId,
      createdByAdminName: params.adminName,
      createdByRole: params.adminRole
    };

    if (params.userId && !params.userId.startsWith("offline_")) {
      await setDoc(doc(firestore, "users", params.userId, "bookings", orderNumber), compactFirestoreDoc(booking));
    }

    await setDoc(doc(firestore, "bookings", orderNumber), compactFirestoreDoc({
      ...booking,
      userDisplayName: params.name,
      userPhone: params.mobile
    }));

    return orderNumber;
  },

  async updateBooking(orderNumber: string, userId: string, updates: Partial<AsquareBooking>): Promise<boolean> {
    try {
      const firestore = getAsquareFirestore();
      const bookingRef = doc(firestore, "bookings", orderNumber);
      const existingSnapshot = await getDoc(bookingRef);
      const existingBooking = existingSnapshot.exists()
        ? parseBooking(existingSnapshot.data() as Record<string, unknown>)
        : null;
      const nextUpdates: Partial<AsquareBooking> = { ...updates };
      if (
        String(updates.paymentStatus ?? "").toLowerCase() === "completed" &&
        !existingBooking?.paymentCompletedAt &&
        !nextUpdates.paymentCompletedAt
      ) {
        nextUpdates.paymentCompletedAt = new Date();
      }

      await setDoc(bookingRef, compactFirestoreDoc(nextUpdates as Record<string, unknown>), { merge: true });
      const compactedUpdates = compactFirestoreDoc(updates as Record<string, unknown>);
      await setDoc(doc(firestore, "bookings", orderNumber), compactedUpdates, { merge: true });

      if (userId && !userId.startsWith("offline_")) {
        await setDoc(doc(firestore, "users", userId, "bookings", orderNumber), nextUpdates, { merge: true });
        await setDoc(doc(firestore, "users", userId, "bookings", orderNumber), compactedUpdates, { merge: true });
      }

      return true;
    } catch (error) {
      console.error("Error updating booking:", error);
      return false;
    }
  },

  async deleteBooking(orderNumber: string, userId: string, deletedBy?: AdminActor): Promise<boolean> {
    try {
      const firestore = getAsquareFirestore();
      const bookingRef = doc(firestore, "bookings", orderNumber);
      const snapshot = await getDoc(bookingRef);

      if (snapshot.exists()) {
        const booking = parseBooking(snapshot.data() as Record<string, unknown>);
        await setDoc(doc(firestore, "deleted_bookings", orderNumber), compactFirestoreDoc({
          ...booking,
          deletedAt: new Date(),
          deletedBy: deletedBy ?? { id: "unknown", name: "Unknown", role: "unknown" }
        }));

        if (booking.bookingStatus === "confirmed" || booking.bookingStatus === "completed") {
          const seats = (booking.items || []).reduce((sum, item) => {
            return isHelicopterItem(item) ? sum + Number(item.quantity ?? 0) : sum;
          }, 0);
          if (seats > 0) {
            await setDoc(doc(firestore, "counters", "helicopter_bookings"), { count: increment(-seats) }, { merge: true });
          }
        }
      }

      await deleteDoc(bookingRef);
      if (userId && !userId.startsWith("offline_")) {
        await deleteDoc(doc(getAsquareFirestore(), "users", userId, "bookings", orderNumber));
      }
      return true;
    } catch (error) {
      console.error("Error deleting booking:", error);
      return false;
    }
  },

  async sendPaymentLink(orderNumber: string, templateName?: string, headerImage?: string): Promise<{
    success: boolean;
    message?: string;
    link?: string;
    interaktSuccess?: boolean;
    interaktStatus?: number;
    interaktResponse?: Record<string, unknown>;
  }> {
    const result = await postCloudFunction(
      INTERAKT_PAYMENT_LINK_FUNCTION_URL,
      {
        orderNumber,
        templateName,
        ...(typeof headerImage === "string" && headerImage.trim() ? { headerImage: headerImage.trim() } : {})
      },
      true
    );

    if (!result.ok) {
      return { success: false, message: result.error };
    }

    const link = typeof result.data?.paymentLink === "string" ? result.data.paymentLink : undefined;
    const interaktStatus = typeof result.data?.interaktStatus === "number" ? result.data.interaktStatus : undefined;
    const interaktResponse = (result.data?.interaktResponse as Record<string, unknown> | undefined) ?? undefined;
    const interaktSuccess = interaktStatus === undefined ? true : interaktStatus >= 200 && interaktStatus < 300;

    return { success: true, link, interaktSuccess, interaktStatus, interaktResponse };
  },

  async triggerInteraktBookingConfirmation(
    orderNumber: string,
    forceResend = true
  ): Promise<{ success: boolean; message?: string; interaktResponse?: Record<string, unknown> }> {
    const result = await postCloudFunction(
      INTERAKT_CONFIRM_FUNCTION_URL,
      { orderNumber, templateName: "booking_confirm_pdf_util", forceResend },
      true
    );

    if (!result.ok) {
      return {
        success: false,
        message: result.error,
        interaktResponse: (result.data?.interaktResponse as Record<string, unknown> | undefined) ?? undefined
      };
    }

    return {
      success: true,
      interaktResponse: (result.data?.interaktResponse as Record<string, unknown> | undefined) ?? undefined
    };
  },

  async triggerInteraktPaymentRequest(params: {
    orderNumber: string;
    customerName: string;
    activityName: string;
    bookingDate: string;
    locationName: string;
    paymentAmount: string;
    paymentLink: string;
    forceResend?: boolean;
  }): Promise<{ success: boolean; message?: string; interaktResponse?: Record<string, unknown> }> {
    const bodyValues = [
      String(params.customerName ?? "").trim(),
      String(params.orderNumber ?? "").trim(),
      String(params.activityName ?? "").trim(),
      String(params.bookingDate ?? "").trim(),
      String(params.locationName ?? "").trim(),
      String(params.paymentAmount ?? "").trim(),
      String(params.paymentLink ?? "").trim()
    ];

    const result = await postCloudFunction(
      INTERAKT_CONFIRM_FUNCTION_URL,
      {
        orderNumber: params.orderNumber,
        templateName: "a_sqaure_payment_request",
        bodyValues,
        forceResend: params.forceResend === true
      },
      true
    );

    if (!result.ok) {
      return {
        success: false,
        message: result.error,
        interaktResponse: (result.data?.interaktResponse as Record<string, unknown> | undefined) ?? undefined
      };
    }

    return {
      success: true,
      interaktResponse: (result.data?.interaktResponse as Record<string, unknown> | undefined) ?? undefined
    };
  },

  async triggerRescheduleNotification(
    orderNumber: string,
    oldDate: string,
    newDate: string,
    locationName: string,
    phoneNumber: string,
    customerName: string
  ): Promise<boolean> {
    const result = await postCloudFunction(
      RESCHEDULE_NOTIFICATION_URL,
      { orderNumber, oldDate, newDate, locationName, phoneNumber, customerName },
      false
    );
    return result.ok;
  },

  async triggerPaymentFailedNotification(orderNumber: string, phoneNumber: string, customerName: string): Promise<boolean> {
    const result = await postCloudFunction(
      PAYMENT_FAILED_NOTIFICATION_URL,
      { orderNumber, phoneNumber, customerName },
      false
    );
    return result.ok;
  },

  async logRescheduleEvent(
    orderNumber: string,
    previousDetails: Record<string, unknown>,
    newDetails: Record<string, unknown>,
    actor: AdminActor
  ): Promise<boolean> {
    try {
      const firestore = getAsquareFirestore();
      const logRef = doc(collection(firestore, "reschedule_logs"));
      await setDoc(logRef, compactFirestoreDoc({
        orderNumber,
        previousDetails,
        newDetails,
        rescheduledBy: actor,
        rescheduledAt: new Date()
      }));
      return true;
    } catch (error) {
      console.error("Failed to log reschedule event:", error);
      return false;
    }
  },

  async confirmRazorpayOrder(params: {
    orderNumber: string;
    razorpayPaymentId: string;
    razorpayOrderId: string;
  }): Promise<boolean> {
    try {
      const url = new URL("https://asquaregokarting.com/Api/api.php");
      url.searchParams.set("key", "asquare_key");
      url.searchParams.set("pswd", "Asquare@012026");
      url.searchParams.set("transac", "confirm_order_by_razorpay");
      url.searchParams.set("razorpay_payment_id", params.razorpayPaymentId);
      url.searchParams.set("razorpay_order_id", params.razorpayOrderId);
      url.searchParams.set("order_number", params.orderNumber);
      url.searchParams.set("payment_status", "1");
      await fetch(url.toString());
      return true;
    } catch (error) {
      console.error("Failed to confirm Razorpay order:", error);
      return false;
    }
  },

  locationToBranchId(locationId: string): string {
    return LOCATION_TO_BRANCH_ID[locationId] ?? "0";
  },

  normalizePhone
};
