import { collection, doc, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc } from "firebase/firestore";
import { initializeFirestore } from "../lib/firebase";
import { getFirestoreSessionUser } from "./firestore-session";
import { TransactionRecord, VendorLedgerEntry } from "./types";

const BILLING_TRANSACTIONS_COLLECTION = "billingTransactions";
const VENDOR_LEDGER_COLLECTION = "vendorLedger";
const USE_FIRESTORE_BILLING = import.meta.env.VITE_USE_FIRESTORE_BILLING !== "false";

export const GST_PERCENT_DEFAULT = 18;
export const VENDOR_SHARE_PERCENT_DEFAULT = 80;

const nowIso = (): string => new Date().toISOString();

const toOptionalString = (value: unknown): string | undefined => {
  const text = String(value ?? "").trim();
  return text ? text : undefined;
};

/** Remove keys whose value is undefined so Firestore never sees them. */
const stripUndefined = <T extends Record<string, unknown>>(obj: T): T =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

const toNumber = (value: unknown, fallback = 0): number => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
};

const getBillingCollection = () => {
  if (!USE_FIRESTORE_BILLING) return null;
  const firestore = initializeFirestore();
  if (!firestore) return null;
  return collection(firestore, BILLING_TRANSACTIONS_COLLECTION);
};

const getLedgerCollection = () => {
  const firestore = initializeFirestore();
  if (!firestore) return null;
  return collection(firestore, VENDOR_LEDGER_COLLECTION);
};

/**
 * Reads the vendor's revenue share percentage from their profile.
 * This is the single source of truth — never overridden at billing time.
 * Returns VENDOR_SHARE_PERCENT_DEFAULT if the profile doesn't exist (safety fallback).
 */
const getVendorRevenueShare = async (vendorId: string): Promise<number> => {
  const firestore = initializeFirestore();
  if (!firestore) return VENDOR_SHARE_PERCENT_DEFAULT;
  const snap = await getDoc(doc(firestore, "vendorDetails", vendorId));
  if (!snap.exists()) return VENDOR_SHARE_PERCENT_DEFAULT;
  const data = snap.data() as Record<string, unknown>;
  const share = toNumber(data.revenueShare, VENDOR_SHARE_PERCENT_DEFAULT);
  return Math.max(0, Math.min(100, share));
};

const generateInvoiceNumber = (): string => {
  const now = new Date();
  const parts = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
    String(now.getSeconds()).padStart(2, "0")
  ].join("");
  return `INV-${parts}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
};

// ─── Revenue split calculation (base-first, then GST) ────────────────────────
/**
 * Correct formula:
 *   vendorBase = round(baseAmount × vendorSharePercent / 100)
 *   vendorGst  = round(gstAmount × vendorSharePercent / 100)
 *   vendorTotal = vendorBase + vendorGst
 *   companyBase = baseAmount - vendorBase
 *   companyGst  = gstAmount - vendorGst
 *   companyTotal = companyBase + companyGst
 *
 * Split is ALWAYS on baseAmount — never on totalAmount.
 * GST is then applied proportionally so vendor+company GST = original GST exactly.
 */
export const computeRevenueSplit = (
  baseAmount: number,
  gstAmount: number,
  vendorSharePercent: number
): {
  vendorBase: number;
  vendorGst: number;
  vendorTotal: number;
  companyBase: number;
  companyGst: number;
  companyTotal: number;
} => {
  const vendorBase = Math.round((baseAmount * vendorSharePercent) / 100);
  const vendorGst = Math.round((gstAmount * vendorSharePercent) / 100);
  const vendorTotal = vendorBase + vendorGst;
  const companyBase = baseAmount - vendorBase;
  const companyGst = gstAmount - vendorGst;
  const companyTotal = companyBase + companyGst;
  return { vendorBase, vendorGst, vendorTotal, companyBase, companyGst, companyTotal };
};

// ─── Mapper ───────────────────────────────────────────────────────────────────
const mapTransactionRecord = (id: string, data: Record<string, unknown>): TransactionRecord => {
  // Support both old (vendorAmount/companyAmount) and new (vendorTotal/companyTotal) field names
  const vendorTotal = data.vendorTotal !== undefined ? toNumber(data.vendorTotal)
    : data.vendorAmount !== undefined ? toNumber(data.vendorAmount) : undefined;
  const companyTotal = data.companyTotal !== undefined ? toNumber(data.companyTotal)
    : data.companyAmount !== undefined ? toNumber(data.companyAmount) : undefined;

  return {
    id,
    invoiceNumber: String(data.invoiceNumber ?? generateInvoiceNumber()),
    customerName: toOptionalString(data.customerName),
    customerPhone: toOptionalString(data.customerPhone),
    totalAmount: toNumber(data.totalAmount),
    baseAmount: data.baseAmount !== undefined ? toNumber(data.baseAmount) : undefined,
    gstAmount: data.gstAmount !== undefined ? toNumber(data.gstAmount) : undefined,
    gstPercent: data.gstPercent !== undefined ? toNumber(data.gstPercent) : undefined,
    paymentMethod: (String(data.paymentMethod ?? "Cash") as TransactionRecord["paymentMethod"]) ?? "Cash",
    refundStatus: (String(data.refundStatus ?? "None") as TransactionRecord["refundStatus"]) ?? "None",
    refundAmount: data.refundAmount !== undefined ? toNumber(data.refundAmount) : undefined,
    transactionDate: String(data.transactionDate ?? nowIso()),
    subtotal: data.subtotal !== undefined ? toNumber(data.subtotal) : undefined,
    tax: data.tax !== undefined ? toNumber(data.tax) : undefined,
    discount: data.discount !== undefined ? toNumber(data.discount) : undefined,
    source: data.source === "Booking" ? "Booking" : "POS",
    bookingId: toOptionalString(data.bookingId),
    locationId: toOptionalString(data.locationId),
    vendorId: toOptionalString(data.vendorId),
    gameId: toOptionalString(data.gameId),
    subGameId: toOptionalString(data.subGameId),
    variantId: toOptionalString(data.variantId),
    vendorSharePercent: data.vendorSharePercent !== undefined ? toNumber(data.vendorSharePercent) : undefined,
    vendorBase: data.vendorBase !== undefined ? toNumber(data.vendorBase) : undefined,
    vendorGst: data.vendorGst !== undefined ? toNumber(data.vendorGst) : undefined,
    vendorTotal,
    companyBase: data.companyBase !== undefined ? toNumber(data.companyBase) : undefined,
    companyGst: data.companyGst !== undefined ? toNumber(data.companyGst) : undefined,
    companyTotal,
    // deprecated aliases — kept for backward compat with old records
    vendorAmount: vendorTotal,
    companyAmount: companyTotal,
    createdBy: toOptionalString(data.createdBy),
    createdByName: toOptionalString(data.createdByName),
    createdAt: toOptionalString(data.createdAt),
    items: Array.isArray(data.items)
      ? data.items
          .map((item) => {
            if (!item || typeof item !== "object" || Array.isArray(item)) return null;
            const row = item as Record<string, unknown>;
            return {
              itemName: String(row.itemName ?? "Item"),
              quantity: Math.max(1, Math.floor(toNumber(row.quantity, 1))),
              unitPrice: Math.max(0, toNumber(row.unitPrice)),
              gameId: toOptionalString(row.gameId),
              subGameId: toOptionalString(row.subGameId),
              variantId: toOptionalString(row.variantId),
              vendorId: toOptionalString(row.vendorId),
              itemBaseAmount:     row.itemBaseAmount     !== undefined ? toNumber(row.itemBaseAmount)     : undefined,
              itemGstAmount:      row.itemGstAmount      !== undefined ? toNumber(row.itemGstAmount)      : undefined,
              vendorSharePercent: row.vendorSharePercent !== undefined ? toNumber(row.vendorSharePercent) : undefined,
              vendorBase:         row.vendorBase         !== undefined ? toNumber(row.vendorBase)         : undefined,
              vendorGst:          row.vendorGst          !== undefined ? toNumber(row.vendorGst)          : undefined,
              vendorTotal:        row.vendorTotal        !== undefined ? toNumber(row.vendorTotal)        : undefined,
              companyBase:        row.companyBase        !== undefined ? toNumber(row.companyBase)        : undefined,
              companyGst:         row.companyGst         !== undefined ? toNumber(row.companyGst)         : undefined,
              companyTotal:       row.companyTotal       !== undefined ? toNumber(row.companyTotal)       : undefined,
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
      : []
  };
};

// ─── Public read helpers ──────────────────────────────────────────────────────
export const isFirestoreBillingActive = (): boolean => Boolean(getBillingCollection());

export const listFirestoreBillingTransactions = async (): Promise<TransactionRecord[]> => {
  const billingCollection = getBillingCollection();
  if (!billingCollection) throw new Error("Firestore billing is not configured.");
  const snapshot = await getDocs(query(billingCollection, orderBy("transactionDate", "desc"), limit(1000)));
  return snapshot.docs.map((item) => mapTransactionRecord(item.id, item.data() as Record<string, unknown>));
};

export const getFirestoreBillingTransactionById = async (transactionId: string): Promise<TransactionRecord> => {
  const billingCollection = getBillingCollection();
  if (!billingCollection) throw new Error("Firestore billing is not configured.");
  const snapshot = await getDoc(doc(billingCollection, transactionId));
  if (!snapshot.exists()) throw new Error("Transaction not found.");
  return mapTransactionRecord(snapshot.id, snapshot.data() as Record<string, unknown>);
};

export const getFirestoreBillingInvoice = async (invoiceNumber: string): Promise<TransactionRecord> => {
  const transactions = await listFirestoreBillingTransactions();
  const invoice = transactions.find((item) => item.invoiceNumber === invoiceNumber);
  if (!invoice) throw new Error("Invoice not found.");
  return invoice;
};

// ─── Create transaction ───────────────────────────────────────────────────────
export const createFirestoreBillingTransaction = async (
  token: string,
  payload: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    leadId?: string;
    items: Array<{
      itemName: string;
      quantity: number;
      unitPrice: number;
      gameId?: string;
      subGameId?: string;
      variantId?: string;
      vendorId?: string;
    }>;
    discount?: number;
    gstPercent?: number;
    tax?: number;
    paymentMethod: "Cash" | "Card" | "UPI" | "Online";
    locationId?: string;
    vendorId?: string;
    gameId?: string;
    subGameId?: string;
    variantId?: string;
  }
): Promise<TransactionRecord> => {
  const billingCollection = getBillingCollection();
  if (!billingCollection) throw new Error("Firestore billing is not configured.");

  const sessionUser = await getFirestoreSessionUser(token);
  const createdAt = nowIso();

  // ── Transaction-level totals ────────────────────────────────────────────────
  const gstPercent = toNumber(payload.gstPercent, GST_PERCENT_DEFAULT);
  const subtotal = payload.items.reduce(
    (sum, item) => sum + Math.max(1, Math.floor(item.quantity)) * Math.max(0, item.unitPrice),
    0
  );
  const discount = Math.max(0, toNumber(payload.discount));
  const baseAmount = Math.max(0, subtotal - discount);
  const gstAmount = Math.round((baseAmount * gstPercent) / 100);
  const totalAmount = baseAmount + gstAmount;

  // ── Fetch vendor shares for all unique vendorIds in parallel (source of truth) ──
  const uniqueVendorIds = [...new Set(
    payload.items.map((i) => i.vendorId).filter((v): v is string => Boolean(v))
  )];
  const vendorShareMap = new Map<string, number>();
  await Promise.all(
    uniqueVendorIds.map(async (vid) => {
      vendorShareMap.set(vid, await getVendorRevenueShare(vid));
    })
  );

  // primaryVendorId: first item with a vendorId (backward-compat Firestore query field)
  const primaryVendorId = payload.items.find((i) => i.vendorId)?.vendorId ?? undefined;

  // ── Compute per-item splits ────────────────────────────────────────────────
  // Use the items type from TransactionRecord so both branches share one shape.
  type TxnItem = NonNullable<TransactionRecord["items"]>[number];

  // Pre-compute item bases/GSTs with last-item residual correction so that
  // sum(itemBaseAmounts) === baseAmount and sum(itemGstAmounts) === gstAmount exactly.
  const itemSubtotals = payload.items.map(
    (item) => Math.max(1, Math.floor(item.quantity)) * Math.max(0, item.unitPrice)
  );
  const itemRawBases = itemSubtotals.map((st) =>
    subtotal > 0 ? Math.round((st / subtotal) * baseAmount) : 0
  );
  if (itemRawBases.length > 0) {
    itemRawBases[itemRawBases.length - 1] += baseAmount - itemRawBases.reduce((s, a) => s + a, 0);
  }
  const itemRawGsts = itemRawBases.map((base) => Math.round((base * gstPercent) / 100));
  if (itemRawGsts.length > 0) {
    itemRawGsts[itemRawGsts.length - 1] += gstAmount - itemRawGsts.reduce((s, a) => s + a, 0);
  }

  const itemsWithSplits = payload.items.map((item, idx): TxnItem => {
    const itemBaseAmount = itemRawBases[idx] ?? 0;
    const itemGstAmount = itemRawGsts[idx] ?? 0;

    if (item.vendorId) {
      const sharePercent = vendorShareMap.get(item.vendorId) ?? VENDOR_SHARE_PERCENT_DEFAULT;
      const split = computeRevenueSplit(itemBaseAmount, itemGstAmount, sharePercent);
      return {
        itemName: String(item.itemName ?? "Item").trim() || "Item",
        quantity: Math.max(1, Math.floor(item.quantity)),
        unitPrice: Math.max(0, item.unitPrice),
        gameId: item.gameId,
        subGameId: item.subGameId,
        variantId: item.variantId,
        vendorId: item.vendorId,
        itemBaseAmount,
        itemGstAmount,
        vendorSharePercent: sharePercent,
        vendorBase: split.vendorBase,
        vendorGst: split.vendorGst,
        vendorTotal: split.vendorTotal,
        companyBase: split.companyBase,
        companyGst: split.companyGst,
        companyTotal: split.companyTotal,
      };
    }
    // Company-owned item: 100% to company
    return {
      itemName: String(item.itemName ?? "Item").trim() || "Item",
      quantity: Math.max(1, Math.floor(item.quantity)),
      unitPrice: Math.max(0, item.unitPrice),
      gameId: item.gameId,
      subGameId: item.subGameId,
      variantId: item.variantId,
      itemBaseAmount,
      itemGstAmount,
      vendorBase: 0,
      vendorGst: 0,
      vendorTotal: 0,
      companyBase: itemBaseAmount,
      companyGst: itemGstAmount,
      companyTotal: itemBaseAmount + itemGstAmount,
    };
  });

  // ── Aggregate item splits to transaction level ────────────────────────────
  const txnVendorBase  = itemsWithSplits.reduce((s, i) => s + (i.vendorBase  ?? 0), 0);
  const txnVendorGst   = itemsWithSplits.reduce((s, i) => s + (i.vendorGst   ?? 0), 0);
  const txnVendorTotal = txnVendorBase + txnVendorGst;
  const txnCompanyBase  = itemsWithSplits.reduce((s, i) => s + (i.companyBase  ?? 0), 0);
  const txnCompanyGst   = itemsWithSplits.reduce((s, i) => s + (i.companyGst   ?? 0), 0);
  const txnCompanyTotal = txnCompanyBase + txnCompanyGst;

  const nextId = `txn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const invoiceNumber = generateInvoiceNumber();

  const nextRecord: TransactionRecord = {
    id: nextId,
    invoiceNumber,
    customerName: payload.customerName.trim() || "Customer",
    customerPhone: payload.customerPhone.trim(),
    totalAmount,
    baseAmount,
    gstAmount,
    gstPercent,
    paymentMethod: payload.paymentMethod,
    refundStatus: "None",
    transactionDate: createdAt,
    subtotal,
    tax: gstAmount,
    discount,
    source: "POS",
    locationId: payload.locationId,
    vendorId: primaryVendorId,
    gameId: payload.gameId,
    subGameId: payload.subGameId,
    variantId: payload.variantId,
    // Transaction-level split = aggregated from all item splits
    vendorBase:   txnVendorTotal > 0 ? txnVendorBase  : undefined,
    vendorGst:    txnVendorTotal > 0 ? txnVendorGst   : undefined,
    vendorTotal:  txnVendorTotal > 0 ? txnVendorTotal  : undefined,
    companyBase:  txnCompanyBase,
    companyGst:   txnCompanyGst,
    companyTotal: txnCompanyTotal,
    // deprecated aliases for backward compat
    vendorAmount:  txnVendorTotal > 0 ? txnVendorTotal  : undefined,
    companyAmount: txnCompanyTotal,
    createdBy: sessionUser.id,
    createdByName: sessionUser.name,
    createdAt,
    items: itemsWithSplits
  };

  // Strip undefined at top level AND recursively strip item-level undefineds for Firestore
  const firestoreRecord = {
    ...stripUndefined(nextRecord as unknown as Record<string, unknown>),
    items: itemsWithSplits.map((item) => stripUndefined(item as unknown as Record<string, unknown>))
  };
  await setDoc(doc(billingCollection, nextId), firestoreRecord);

  // ── Write ledger entries — one per unique vendorId ────────────────────────
  const ledgerCollection = getLedgerCollection();
  if (ledgerCollection && uniqueVendorIds.length > 0) {
    // Aggregate per-vendor totals from item splits
    const ledgerByVendor = new Map<string, { vendorBase: number; vendorGst: number; vendorTotal: number }>();
    for (const item of itemsWithSplits) {
      if (!item.vendorId || !(item.vendorTotal ?? 0)) continue;
      const acc = ledgerByVendor.get(item.vendorId) ?? { vendorBase: 0, vendorGst: 0, vendorTotal: 0 };
      acc.vendorBase  += item.vendorBase  ?? 0;
      acc.vendorGst   += item.vendorGst   ?? 0;
      acc.vendorTotal += item.vendorTotal ?? 0;
      ledgerByVendor.set(item.vendorId, acc);
    }
    for (const [vid, totals] of ledgerByVendor.entries()) {
      if (totals.vendorTotal <= 0) continue;
      const ledgerEntry: VendorLedgerEntry = {
        id: `le-${nextId}-${vid}`,   // unique per vendor per transaction
        vendorId: vid,
        vendorBase: totals.vendorBase,
        vendorGst: totals.vendorGst,
        amount: totals.vendorTotal,
        type: "credit",
        referenceId: nextId,
        invoiceNumber,
        locationId: payload.locationId,
        date: createdAt,
        createdAt
      };
      await setDoc(
        doc(ledgerCollection, ledgerEntry.id),
        stripUndefined(ledgerEntry as unknown as Record<string, unknown>)
      );
    }
  }

  return nextRecord;
};

// ─── Refund ───────────────────────────────────────────────────────────────────
export const refundFirestoreBillingTransaction = async (
  transactionId: string,
  payload: { refundAmount: number; reason: string }
): Promise<TransactionRecord> => {
  const billingCollection = getBillingCollection();
  if (!billingCollection) throw new Error("Firestore billing is not configured.");

  const existing = await getFirestoreBillingTransactionById(transactionId);
  const refundAmount = Math.max(0, Math.min(existing.totalAmount, toNumber(payload.refundAmount)));
  const refundStatus: TransactionRecord["refundStatus"] =
    refundAmount >= existing.totalAmount ? "Full" : "Partial";
  await updateDoc(doc(billingCollection, transactionId), {
    refundAmount,
    refundStatus,
    refundReason: payload.reason.trim(),
    updatedAt: nowIso()
  });
  return { ...existing, refundAmount, refundStatus };
};

// ─── Revenue summary ──────────────────────────────────────────────────────────
export const summarizeFirestoreBillingRevenue = async (
  queryFilter?: { from?: string; to?: string }
): Promise<{
  totalRevenue: number;
  totalTransactions: number;
  averageTransactionValue: number;
  paymentMethodBreakdown: Record<string, number>;
  refundsCount: number;
  refundsValue: number;
}> => {
  const transactions = await listFirestoreBillingTransactions();
  const filtered = transactions.filter((item) => {
    if (queryFilter?.from && item.transactionDate < queryFilter.from) return false;
    if (queryFilter?.to && item.transactionDate > `${queryFilter.to}T23:59:59.999Z`) return false;
    return true;
  });

  const totalRevenue = filtered.reduce((sum, item) => sum + item.totalAmount, 0);
  const refundsValue = filtered.reduce((sum, item) => sum + (item.refundAmount ?? 0), 0);
  const paymentMethodBreakdown = filtered.reduce<Record<string, number>>((acc, item) => {
    acc[item.paymentMethod] = (acc[item.paymentMethod] ?? 0) + item.totalAmount;
    return acc;
  }, {});

  return {
    totalRevenue,
    totalTransactions: filtered.length,
    averageTransactionValue: filtered.length > 0 ? totalRevenue / filtered.length : 0,
    paymentMethodBreakdown,
    refundsCount: filtered.filter((item) => item.refundStatus !== "None").length,
    refundsValue
  };
};

// ─── Backfill historical records ──────────────────────────────────────────────
/**
 * Reads all existing billing transactions and patches any that are missing the
 * new structured split fields (vendorBase/vendorGst/vendorTotal etc.).
 *
 * Safe: only writes when fields are absent; skips fully-formed records.
 * Returns { patched, skipped } counts.
 */
export const backfillFirestoreTransactions = async (): Promise<{ patched: number; skipped: number }> => {
  const billingCollection = getBillingCollection();
  if (!billingCollection) throw new Error("Firestore billing is not configured.");

  const snapshot = await getDocs(query(billingCollection, orderBy("transactionDate", "desc"), limit(1000)));
  let patched = 0;
  let skipped = 0;

  for (const docSnap of snapshot.docs) {
    const data = docSnap.data() as Record<string, unknown>;

    // Already fully patched — has new fields
    if (data.vendorBase !== undefined && data.companyTotal !== undefined) {
      skipped++;
      continue;
    }

    const baseAmount = toNumber(data.baseAmount ?? data.subtotal);
    const gstAmount = toNumber(data.gstAmount ?? data.tax);
    const totalAmount = toNumber(data.totalAmount);
    const vendorId = toOptionalString(data.vendorId);
    const vendorSharePercent = toNumber(data.vendorSharePercent, VENDOR_SHARE_PERCENT_DEFAULT);

    // Derive gstPercent if missing
    const gstPercent = data.gstPercent !== undefined
      ? toNumber(data.gstPercent)
      : baseAmount > 0 ? Math.round((gstAmount / baseAmount) * 100) : GST_PERCENT_DEFAULT;

    // Correct baseAmount/gstAmount if they weren't stored properly
    const correctedBase = baseAmount || Math.round(totalAmount / (1 + gstPercent / 100));
    const correctedGst = gstAmount || (totalAmount - correctedBase);

    const patch: Record<string, unknown> = {
      baseAmount: correctedBase,
      gstAmount: correctedGst,
      gstPercent,
      // Always recalculate to ensure consistency
      companyBase: correctedBase,
      companyGst: correctedGst,
      companyTotal: totalAmount
    };

    if (vendorId) {
      const split = computeRevenueSplit(correctedBase, correctedGst, vendorSharePercent);
      patch.vendorBase = split.vendorBase;
      patch.vendorGst = split.vendorGst;
      patch.vendorTotal = split.vendorTotal;
      patch.vendorAmount = split.vendorTotal; // deprecated alias
      patch.companyBase = split.companyBase;
      patch.companyGst = split.companyGst;
      patch.companyTotal = split.companyTotal;
      patch.companyAmount = split.companyTotal; // deprecated alias
    }

    await updateDoc(doc(billingCollection, docSnap.id), patch);
    patched++;
  }

  return { patched, skipped };
};
