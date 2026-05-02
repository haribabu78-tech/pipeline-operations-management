import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  QueryConstraint,
  runTransaction,
  startAfter,
  updateDoc,
  where,
  writeBatch
} from "firebase/firestore";
import { initializeFirestore } from "../lib/firebase";
import { LeadImportDraft, LeadImportResult, LeadImportSkippedRow, LeadRecord } from "./types";
import { listFirestoreUsers } from "./users-firestore";

const LEADS_COLLECTION = "leads";
const LEAD_ASSIGNMENT_META_COLLECTION = "leadAssignmentMeta";
const LEAD_ASSIGNMENT_POINTER_DOC = "roundRobin";
const MAX_BATCH_SIZE = 450;
const USE_FIRESTORE_LEADS = import.meta.env.VITE_USE_FIRESTORE_LEADS !== "false";
const LEAD_STATUS_VALUES: LeadRecord["status"][] = ["Pending", "Assigned", "Completed", "Callback", "NotInterested", "NoAnswer"];

const nowIso = (): string => new Date().toISOString();

const isLeadStatus = (value: unknown): value is LeadRecord["status"] =>
  typeof value === "string" && LEAD_STATUS_VALUES.includes(value as LeadRecord["status"]);

const isMissing = (value: unknown): boolean => String(value ?? "").trim() === "";

const toOptionalString = (value: unknown): string | undefined => {
  const text = String(value ?? "").trim();
  return text ? text : undefined;
};

const toOptionalRating = (value: unknown): number | undefined => {
  if (value === null || value === undefined || String(value).trim() === "") {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  return Math.max(1, Math.min(5, Math.round(parsed)));
};

const userIdFromToken = (token: string): string | null => {
  const mockMatch = /^mock-(.+)$/.exec(token);
  if (mockMatch?.[1]) {
    return mockMatch[1];
  }
  return null;
};

const getLeadAssignmentPointerRef = () => {
  const firestore = initializeFirestore();
  if (!firestore) {
    return null;
  }
  return doc(firestore, LEAD_ASSIGNMENT_META_COLLECTION, LEAD_ASSIGNMENT_POINTER_DOC);
};

const sortTelecallersForRoundRobin = <T extends { id: string; name: string }>(users: T[]): T[] =>
  [...users].sort((left, right) => {
    const nameDiff = left.name.localeCompare(right.name);
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return left.id.localeCompare(right.id);
  });

const pickNextTelecallerId = (telecallerIds: string[], lastAssignedTelecallerId?: string): string | undefined => {
  if (telecallerIds.length === 0) {
    return undefined;
  }
  if (!lastAssignedTelecallerId) {
    return telecallerIds[0];
  }
  const currentIndex = telecallerIds.findIndex((telecallerId) => telecallerId === lastAssignedTelecallerId);
  if (currentIndex === -1) {
    return telecallerIds[0];
  }
  return telecallerIds[(currentIndex + 1) % telecallerIds.length];
};

const resolveAutoAssignedTelecallerId = async (): Promise<string | undefined> => {
  const pointerRef = getLeadAssignmentPointerRef();
  if (!pointerRef) {
    return undefined;
  }

  const activeTelecallers = sortTelecallersForRoundRobin(await listFirestoreUsers({ role: "Telecaller", status: "Active" }));
  const activeTelecallerIds = activeTelecallers.map((telecaller) => telecaller.id);
  if (activeTelecallerIds.length === 0) {
    return undefined;
  }

  return runTransaction(pointerRef.firestore, async (transaction) => {
    const snapshot = await transaction.get(pointerRef);
    const pointerData = snapshot.exists() ? (snapshot.data() as Record<string, unknown>) : {};
    const nextTelecallerId = pickNextTelecallerId(activeTelecallerIds, toOptionalString(pointerData.lastAssignedTelecallerId));
    if (!nextTelecallerId) {
      return undefined;
    }
    transaction.set(
      pointerRef,
      {
        lastAssignedTelecallerId: nextTelecallerId,
        updatedAt: nowIso()
      },
      { merge: true }
    );
    return nextTelecallerId;
  });
};

const mapLeadRecord = (id: string, data: Record<string, unknown>): LeadRecord => {
  const createdAt = String(data.createdAt ?? nowIso());
  const updatedAt = String(data.updatedAt ?? createdAt);
  return {
    id,
    customerName: String(data.customerName ?? "Unknown"),
    customerPhone: String(data.customerPhone ?? ""),
    customerEmail: toOptionalString(data.customerEmail),
    branchId: toOptionalString(data.branchId ?? data.branch_id),
    sourceLoginBranchId: toOptionalString(data.sourceLoginBranchId ?? data.source_login_branch_id),
    source: String(data.source ?? "Manual"),
    status: isLeadStatus(data.status) ? data.status : "Pending",
    assignedTo: toOptionalString(data.assignedTo),
    feedbackNotes: toOptionalString(data.feedbackNotes),
    followUpDate: toOptionalString(data.followUpDate),
    nextAction: toOptionalString(data.nextAction),
    feedbackRating: toOptionalRating(data.feedbackRating ?? data.feedback_rating ?? data.starRating ?? data.star_rating),
    feedbackSubmittedAt: toOptionalString(data.feedbackSubmittedAt),
    feedbackSubmittedBy: toOptionalString(data.feedbackSubmittedBy),
    createdAt,
    updatedAt
  };
};

const getLeadsCollection = () => {
  if (!USE_FIRESTORE_LEADS) {
    return null;
  }
  const firestore = initializeFirestore();
  if (!firestore) {
    return null;
  }
  return collection(firestore, LEADS_COLLECTION);
};

const sortLeads = (leads: LeadRecord[]): LeadRecord[] =>
  [...leads].sort((left, right) => right.createdAt.localeCompare(left.createdAt));

const parseLeadCursor = (value?: string): { createdAt: string; id: string } | null => {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return null;
  }
  const [createdAtEncoded, idEncoded] = raw.split("::");
  if (!createdAtEncoded || !idEncoded) {
    return null;
  }
  try {
    const createdAt = decodeURIComponent(createdAtEncoded);
    const id = decodeURIComponent(idEncoded);
    if (!createdAt || !id) {
      return null;
    }
    return { createdAt, id };
  } catch {
    return null;
  }
};

const toLeadCursor = (lead: LeadRecord): string =>
  `${encodeURIComponent(lead.createdAt)}::${encodeURIComponent(lead.id)}`;

const buildLeadDocument = (
  payload: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    source?: string;
    assignedTo?: string;
    sourceLoginId?: string;
    sourceLoginBranchId?: string;
    sourceLoginDateTime?: string;
  },
  meta?: {
    importedBy?: string;
    sheetName?: string;
    rowNumber?: number;
  }
): Omit<LeadRecord, "id"> & {
  importedBy?: string;
  importSheet?: string;
  importRowNumber?: number;
  sourceLoginId?: string;
  sourceLoginBranchId?: string;
  sourceLoginDateTime?: string;
} => {
  const createdAt = nowIso();
  const assignedTo = toOptionalString(payload.assignedTo);
  const customerEmail = toOptionalString(payload.customerEmail);
  const importedBy = toOptionalString(meta?.importedBy);
  const importSheet = toOptionalString(meta?.sheetName);
  const document: Omit<LeadRecord, "id"> & {
    importedBy?: string;
    importSheet?: string;
    importRowNumber?: number;
    sourceLoginId?: string;
    sourceLoginBranchId?: string;
    sourceLoginDateTime?: string;
  } = {
    customerName: payload.customerName.trim(),
    customerPhone: payload.customerPhone.trim(),
    source: toOptionalString(payload.source) ?? "Manual",
    status: assignedTo ? "Assigned" : "Pending",
    createdAt,
    updatedAt: createdAt
  };

  if (customerEmail) {
    document.customerEmail = customerEmail;
  }
  if (assignedTo) {
    document.assignedTo = assignedTo;
  }
  if (importedBy) {
    document.importedBy = importedBy;
  }
  if (importSheet) {
    document.importSheet = importSheet;
  }
  if (typeof meta?.rowNumber === "number") {
    document.importRowNumber = meta.rowNumber;
  }
  if (toOptionalString(payload.sourceLoginId)) {
    document.sourceLoginId = toOptionalString(payload.sourceLoginId);
  }
  if (toOptionalString(payload.sourceLoginBranchId)) {
    document.sourceLoginBranchId = toOptionalString(payload.sourceLoginBranchId);
  }
  if (toOptionalString(payload.sourceLoginDateTime)) {
    document.sourceLoginDateTime = toOptionalString(payload.sourceLoginDateTime);
  }

  return document;
};

export const isFirestoreLeadsActive = (): boolean => Boolean(getLeadsCollection());

export const listFirestoreLeads = async (filter?: {
  status?: LeadRecord["status"];
  assignedTo?: string;
  limit?: number;
  cursor?: string;
}): Promise<{ leads: LeadRecord[]; nextCursor?: string }> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const constraints: QueryConstraint[] = [];
  if (filter?.status) {
    constraints.push(where("status", "==", filter.status));
  }
  if (filter?.assignedTo) {
    constraints.push(where("assignedTo", "==", filter.assignedTo));
  }

  constraints.push(orderBy("createdAt", "desc"));
  constraints.push(orderBy(documentId(), "desc"));

  const parsedCursor = parseLeadCursor(filter?.cursor);
  if (parsedCursor) {
    constraints.push(startAfter(parsedCursor.createdAt, parsedCursor.id));
  }

  const requestedLimit =
    typeof filter?.limit === "number" && Number.isFinite(filter.limit) ? Math.round(filter.limit) : undefined;
  const safeLimit =
    typeof requestedLimit === "number" && requestedLimit > 0 ? Math.min(Math.max(requestedLimit, 1), 500) : undefined;
  if (safeLimit) {
    constraints.push(limit(safeLimit + 1));
  }

  const leadQuery = query(leadsCollection, ...constraints);
  const snapshot = await getDocs(leadQuery);
  const leads = snapshot.docs.map((item) => mapLeadRecord(item.id, item.data() as Record<string, unknown>));

  if (!safeLimit) {
    return { leads: sortLeads(leads) };
  }

  const hasMore = leads.length > safeLimit;
  const pageRows = hasMore ? leads.slice(0, safeLimit) : leads;
  const nextCursor = hasMore && pageRows.length > 0 ? toLeadCursor(pageRows[pageRows.length - 1]) : undefined;
  return { leads: pageRows, nextCursor };
};

export const getFirestoreLeadById = async (leadId: string): Promise<LeadRecord> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const snapshot = await getDoc(doc(leadsCollection, leadId));
  if (!snapshot.exists()) {
    throw new Error("Lead not found.");
  }
  return mapLeadRecord(snapshot.id, snapshot.data() as Record<string, unknown>);
};

export const getFirestoreLeadHistory = async (phone: string): Promise<LeadRecord[]> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    return [];
  }

  const q = query(leadsCollection, where("customerPhone", "==", phone), orderBy("createdAt", "desc"));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((doc) => mapLeadRecord(doc.id, doc.data()));
};

export const createFirestoreLead = async (
  payload: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    source: string;
    assignedTo?: string;
    sourceLoginId?: string;
    sourceLoginBranchId?: string;
    sourceLoginDateTime?: string;
  },
  token?: string
): Promise<LeadRecord> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const importedBy = token ? userIdFromToken(token) ?? undefined : undefined;
  const resolvedAssignedTo = toOptionalString(payload.assignedTo) ?? (await resolveAutoAssignedTelecallerId());
  const leadDocument = buildLeadDocument({ ...payload, assignedTo: resolvedAssignedTo }, { importedBy });
  const docRef = await addDoc(leadsCollection, leadDocument);
  return { id: docRef.id, ...leadDocument };
};

export const autoAssignYesterdayBookingFeedbackLeads = async (triggeredBy: string): Promise<{ count: number; alreadyDone: boolean }> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  // Check if already processed today
  const today = new Date().toISOString().split("T")[0];
  const firestore = initializeFirestore();
  if (!firestore) {
    throw new Error("Firestore is not configured.");
  }

  const logDocRef = doc(firestore, "feedbackAssignmentLog", today);
  const logSnapshot = await getDoc(logDocRef);
  if (logSnapshot.exists()) {
    return { count: 0, alreadyDone: true };
  }

  // Dynamic import to avoid circular dependency
  const { asquareBookingsApi } = await import("./asquare-bookings");

  // Get yesterday's date
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayDateString = yesterday.toISOString().split("T")[0];

  // Fetch all bookings
  const allBookings = await asquareBookingsApi.listAdminBookings();

  // Filter for yesterday's bookings (by sessionDate)
  const yesterdayBookings = allBookings.filter((booking) => {
    const bookingDate = booking.sessionDate instanceof Date ? booking.sessionDate.toISOString().split("T")[0] : String(booking.sessionDate ?? "").split("T")[0];
    return bookingDate === yesterdayDateString;
  });

  // Create feedback leads for each booking
  let createdCount = 0;
  for (const booking of yesterdayBookings) {
    try {
      await createFirestoreLead({
        customerName: String(booking.customerName || "Customer"),
        customerPhone: String(booking.customerPhone || ""),
        customerEmail: booking.customerEmail ? String(booking.customerEmail) : undefined,
        source: `BookingFeedback:${String(booking.id)}`
        // No assignedTo - let round-robin handle it
      });
      createdCount += 1;
    } catch (err) {
      // Log error but continue processing other bookings
      console.error(`Failed to create feedback lead for booking ${booking.id}:`, err);
    }
  }

  // Write log document to prevent duplicate processing
  const { setDoc } = await import("firebase/firestore");
  await setDoc(
    logDocRef,
    {
      createdAt: nowIso(),
      count: createdCount,
      triggeredBy,
      bookingCount: yesterdayBookings.length
    },
    { merge: true }
  );

  return { count: createdCount, alreadyDone: false };
};

export const claimFirestoreLead = async (token: string, leadId: string): Promise<LeadRecord> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const userId = userIdFromToken(token);
  if (!userId) {
    throw new Error("Cannot claim lead without a valid user token.");
  }

  const leadRef = doc(leadsCollection, leadId);
  const snapshot = await getDoc(leadRef);
  if (!snapshot.exists()) {
    throw new Error("Lead not found.");
  }

  const lead = mapLeadRecord(snapshot.id, snapshot.data() as Record<string, unknown>);
  if (lead.status !== "Pending") {
    throw new Error("Lead already claimed.");
  }

  const updatedAt = nowIso();
  await updateDoc(leadRef, {
    status: "Assigned",
    assignedTo: userId,
    updatedAt
  });

  return { ...lead, status: "Assigned", assignedTo: userId, updatedAt };
};

export const submitFirestoreLeadFeedback = async (
  token: string,
  leadId: string,
  payload: {
    callOutcome: "Completed" | "Callback" | "NotInterested" | "NoAnswer";
    notes: string;
    followUpDate?: string;
    nextAction?: string;
    starRating?: number;
  }
): Promise<LeadRecord> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const leadRef = doc(leadsCollection, leadId);
  const snapshot = await getDoc(leadRef);
  if (!snapshot.exists()) {
    throw new Error("Lead not found.");
  }

  const lead = mapLeadRecord(snapshot.id, snapshot.data() as Record<string, unknown>);
  const updatedAt = nowIso();
  const feedbackSubmittedAt = updatedAt;
  const feedbackSubmittedBy = userIdFromToken(token) ?? undefined;
  const updatePayload: Record<string, unknown> = {
    status: payload.callOutcome,
    updatedAt,
    feedbackNotes: payload.notes,
    feedbackSubmittedAt
  };
  const feedbackRating = toOptionalRating(payload.starRating);

  const followUpDate = toOptionalString(payload.followUpDate);
  const nextAction = toOptionalString(payload.nextAction);
  if (followUpDate) {
    updatePayload.followUpDate = followUpDate;
  } else {
    updatePayload.followUpDate = null;
  }
  if (nextAction) {
    updatePayload.nextAction = nextAction;
  } else {
    updatePayload.nextAction = null;
  }
  if (feedbackSubmittedBy) {
    updatePayload.feedbackSubmittedBy = feedbackSubmittedBy;
  }
  if (typeof feedbackRating === "number") {
    updatePayload.feedbackRating = feedbackRating;
  } else {
    updatePayload.feedbackRating = null;
  }

  await updateDoc(leadRef, updatePayload);

  return {
    ...lead,
    status: payload.callOutcome,
    feedbackNotes: payload.notes,
    followUpDate,
    nextAction,
    feedbackRating,
    feedbackSubmittedAt,
    feedbackSubmittedBy,
    updatedAt
  };
};

export const assignFirestoreLead = async (leadId: string, assignedTo: string): Promise<LeadRecord> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const leadRef = doc(leadsCollection, leadId);
  const snapshot = await getDoc(leadRef);
  if (!snapshot.exists()) {
    throw new Error("Lead not found.");
  }

  const lead = mapLeadRecord(snapshot.id, snapshot.data() as Record<string, unknown>);
  const updatedAt = nowIso();
  const nextAssignedTo = assignedTo.trim();
  await updateDoc(leadRef, {
    status: "Assigned",
    assignedTo: nextAssignedTo,
    updatedAt
  });

  return { ...lead, status: "Assigned", assignedTo: nextAssignedTo, updatedAt };
};

export const removeFirestoreLead = async (leadId: string): Promise<void> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const leadRef = doc(leadsCollection, leadId);
  const snapshot = await getDoc(leadRef);
  if (!snapshot.exists()) {
    throw new Error("Lead not found.");
  }

  await deleteDoc(leadRef);
};

export const metricsFirestoreLeads = async (): Promise<{
  total: number;
  byStatus: Record<string, number>;
  conversionRate: number;
  sourceBreakdown: Record<string, number>;
}> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    return { total: 0, byStatus: {}, conversionRate: 0, sourceBreakdown: {} };
  }

  // Use server-side count queries instead of fetching every lead document.
  const statusCounts = await Promise.all(
    LEAD_STATUS_VALUES.map(async (status) => {
      const q = query(leadsCollection, where("status", "==", status));
      const snapshot = await getCountFromServer(q);
      return [status, snapshot.data().count] as const;
    })
  );

  const byStatus: Record<string, number> = {};
  let total = 0;
  for (const [status, count] of statusCounts) {
    byStatus[status] = count;
    total += count;
  }

  return {
    total,
    byStatus,
    conversionRate: total > 0 ? (byStatus.Completed ?? 0) / total : 0,
    // Source breakdown requires reading every document since source is a free-form string.
    // Omit it here to avoid fetching all leads; analytics views compute it from loaded data.
    sourceBreakdown: {}
  };
};

export const importLeadsIntoFirestore = async (token: string, rows: LeadImportDraft[]): Promise<LeadImportResult> => {
  const leadsCollection = getLeadsCollection();
  if (!leadsCollection) {
    throw new Error("Firestore leads is not configured.");
  }

  const importedBy = userIdFromToken(token) ?? undefined;
  const importedLeads: LeadRecord[] = [];
  const skippedRows: LeadImportSkippedRow[] = [];
  const validRows: Array<{
    sheetName: string;
    rowNumber: number;
    document: Omit<LeadRecord, "id"> & {
      importedBy?: string;
      importSheet?: string;
      importRowNumber?: number;
    };
  }> = [];

  for (const row of rows) {
    if (isMissing(row.customerName)) {
      skippedRows.push({ sheetName: row.sheetName, rowNumber: row.rowNumber, reason: "Missing customer name." });
      continue;
    }
    if (isMissing(row.customerPhone)) {
      skippedRows.push({ sheetName: row.sheetName, rowNumber: row.rowNumber, reason: "Missing customer phone." });
      continue;
    }

    validRows.push({
      sheetName: row.sheetName,
      rowNumber: row.rowNumber,
      document: buildLeadDocument(
        {
          customerName: row.customerName,
          customerPhone: row.customerPhone,
          customerEmail: row.customerEmail,
          source: row.source,
          assignedTo: toOptionalString(row.assignedTo) ?? (await resolveAutoAssignedTelecallerId())
        },
        {
          importedBy,
          sheetName: row.sheetName,
          rowNumber: row.rowNumber
        }
      )
    });
  }

  for (let index = 0; index < validRows.length; index += MAX_BATCH_SIZE) {
    const chunk = validRows.slice(index, index + MAX_BATCH_SIZE);
    const batch = writeBatch(leadsCollection.firestore);
    for (const row of chunk) {
      const nextRef = doc(leadsCollection);
      batch.set(nextRef, row.document);
      importedLeads.push({ id: nextRef.id, ...row.document });
    }
    await batch.commit();
  }

  return {
    importedCount: importedLeads.length,
    skippedCount: skippedRows.length,
    leads: sortLeads(importedLeads),
    skippedRows
  };
};
