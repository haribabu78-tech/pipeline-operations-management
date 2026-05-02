/**
 * Accounting Firestore module.
 *
 * Reads from:
 *   - billingTransactions  (written by billing-firestore.ts)
 *   - vendorLedger         (written by billing-firestore.ts on each transaction)
 *
 * Writes to:
 *   - vendorInvoices       (weekly, Saturday–Friday, per vendor)
 *   - companyInvoices      (weekly, Saturday–Friday, aggregate)
 *
 * Revenue logic:
 *   - Vendor transactions  → vendorTotal = vendorBase + vendorGst (split on baseAmount only)
 *   - Company-owned games  → companyTotal = full totalAmount (no vendorId)
 *   - Company share from vendor games → companyTotal field on transaction
 *
 * This module does NOT modify Activities or Bookings.
 */

import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where
} from "firebase/firestore";
import { initializeFirestore } from "../lib/firebase";
import { CompanyInvoice, TransactionRecord, VendorInvoice, VendorLedgerEntry } from "./types";

const VENDOR_LEDGER_COLLECTION = "vendorLedger";
const VENDOR_INVOICES_COLLECTION = "vendorInvoices";
const COMPANY_INVOICES_COLLECTION = "companyInvoices";
const BILLING_TRANSACTIONS_COLLECTION = "billingTransactions";

const toNumber = (v: unknown, fallback = 0): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const n = Number(v); if (Number.isFinite(n)) return n; }
  return fallback;
};

const nowIso = () => new Date().toISOString();
const getFs = () => initializeFirestore();

// ─── Week boundary helpers (Saturday–Friday) ────────────────────────────────

export const getPeriodStart = (date: Date = new Date()): string => {
  const d = new Date(date);
  const day = d.getDay(); // 0=Sun…6=Sat
  const diff = day >= 6 ? 0 : day + 1;
  d.setDate(d.getDate() - diff);
  return d.toISOString().slice(0, 10);
};

export const getPeriodEnd = (periodStart: string): string => {
  const d = new Date(periodStart);
  d.setDate(d.getDate() + 6);
  return d.toISOString().slice(0, 10);
};

// ─── Mapper helpers ──────────────────────────────────────────────────────────

const mapLedgerEntry = (id: string, data: Record<string, unknown>): VendorLedgerEntry => ({
  id,
  vendorId: String(data.vendorId ?? ""),
  vendorName: data.vendorName ? String(data.vendorName) : undefined,
  vendorBase: data.vendorBase !== undefined ? toNumber(data.vendorBase) : undefined,
  vendorGst: data.vendorGst !== undefined ? toNumber(data.vendorGst) : undefined,
  amount: toNumber(data.amount),
  type: data.type === "debit" ? "debit" : "credit",
  referenceId: String(data.referenceId ?? ""),
  invoiceNumber: data.invoiceNumber ? String(data.invoiceNumber) : undefined,
  locationId: data.locationId ? String(data.locationId) : undefined,
  date: String(data.date ?? nowIso()),
  createdAt: String(data.createdAt ?? nowIso())
});

const mapVendorInvoice = (id: string, data: Record<string, unknown>): VendorInvoice => ({
  id,
  vendorId: String(data.vendorId ?? ""),
  vendorName: data.vendorName ? String(data.vendorName) : undefined,
  periodStart: String(data.periodStart ?? ""),
  periodEnd: String(data.periodEnd ?? ""),
  totalBase: toNumber(data.totalBase),
  totalGst: toNumber(data.totalGst),
  totalAmount: toNumber(data.totalAmount),
  transactionCount: toNumber(data.transactionCount),
  entries: Array.isArray(data.entries)
    ? (data.entries as Record<string, unknown>[]).map((e) => mapLedgerEntry(String(e.id ?? ""), e))
    : [],
  status: data.status === "locked" ? "locked" : "draft",
  generatedAt: String(data.generatedAt ?? nowIso()),
  lockedAt: data.lockedAt ? String(data.lockedAt) : undefined
});

const mapCompanyInvoice = (id: string, data: Record<string, unknown>): CompanyInvoice => ({
  id,
  periodStart: String(data.periodStart ?? ""),
  periodEnd: String(data.periodEnd ?? ""),
  companyOwnedBase: toNumber(data.companyOwnedBase),
  companyOwnedGst: toNumber(data.companyOwnedGst),
  companyOwnedTotal: toNumber(data.companyOwnedTotal),
  companyShareBase: toNumber(data.companyShareBase),
  companyShareGst: toNumber(data.companyShareGst),
  companyShareTotal: toNumber(data.companyShareTotal),
  totalAmount: toNumber(data.totalAmount),
  transactionCount: toNumber(data.transactionCount),
  byVendor: (data.byVendor && typeof data.byVendor === "object" && !Array.isArray(data.byVendor))
    ? Object.fromEntries(Object.entries(data.byVendor as Record<string, unknown>).map(([k, v]) => [k, toNumber(v)]))
    : {},
  byLocation: (data.byLocation && typeof data.byLocation === "object" && !Array.isArray(data.byLocation))
    ? Object.fromEntries(Object.entries(data.byLocation as Record<string, unknown>).map(([k, v]) => [k, toNumber(v)]))
    : {},
  status: data.status === "locked" ? "locked" : "draft",
  generatedAt: String(data.generatedAt ?? nowIso()),
  lockedAt: data.lockedAt ? String(data.lockedAt) : undefined
});

const mapTransaction = (id: string, data: Record<string, unknown>): TransactionRecord => {
  const vendorTotal = data.vendorTotal !== undefined ? toNumber(data.vendorTotal)
    : data.vendorAmount !== undefined ? toNumber(data.vendorAmount) : undefined;
  const companyTotal = data.companyTotal !== undefined ? toNumber(data.companyTotal)
    : data.companyAmount !== undefined ? toNumber(data.companyAmount) : undefined;
  return {
    id,
    invoiceNumber: String(data.invoiceNumber ?? ""),
    totalAmount: toNumber(data.totalAmount),
    baseAmount: data.baseAmount !== undefined ? toNumber(data.baseAmount) : undefined,
    gstAmount: data.gstAmount !== undefined ? toNumber(data.gstAmount) : undefined,
    gstPercent: data.gstPercent !== undefined ? toNumber(data.gstPercent) : undefined,
    paymentMethod: (String(data.paymentMethod ?? "Cash")) as TransactionRecord["paymentMethod"],
    refundStatus: (String(data.refundStatus ?? "None")) as TransactionRecord["refundStatus"],
    refundAmount: data.refundAmount !== undefined ? toNumber(data.refundAmount) : undefined,
    transactionDate: String(data.transactionDate ?? nowIso()),
    discount: data.discount !== undefined ? toNumber(data.discount) : undefined,
    locationId: data.locationId ? String(data.locationId) : undefined,
    vendorId: data.vendorId ? String(data.vendorId) : undefined,
    gameId: data.gameId ? String(data.gameId) : undefined,
    subGameId: data.subGameId ? String(data.subGameId) : undefined,
    variantId: data.variantId ? String(data.variantId) : undefined,
    vendorSharePercent: data.vendorSharePercent !== undefined ? toNumber(data.vendorSharePercent) : undefined,
    vendorBase: data.vendorBase !== undefined ? toNumber(data.vendorBase) : undefined,
    vendorGst: data.vendorGst !== undefined ? toNumber(data.vendorGst) : undefined,
    vendorTotal,
    companyBase: data.companyBase !== undefined ? toNumber(data.companyBase) : undefined,
    companyGst: data.companyGst !== undefined ? toNumber(data.companyGst) : undefined,
    companyTotal,
    vendorAmount: vendorTotal,   // deprecated alias
    companyAmount: companyTotal, // deprecated alias
    source: data.source === "Booking" ? "Booking" : "POS",
    createdBy: data.createdBy ? String(data.createdBy) : undefined,
    createdByName: data.createdByName ? String(data.createdByName) : undefined,
    createdAt: data.createdAt ? String(data.createdAt) : undefined,
    items: Array.isArray(data.items)
      ? data.items
          .map((item) => {
            if (!item || typeof item !== "object" || Array.isArray(item)) return null;
            const row = item as Record<string, unknown>;
            return {
              itemName: String(row.itemName ?? "Item"),
              quantity: Math.max(1, Math.floor(toNumber(row.quantity, 1))),
              unitPrice: Math.max(0, toNumber(row.unitPrice)),
              gameId: row.gameId ? String(row.gameId) : undefined,
              subGameId: row.subGameId ? String(row.subGameId) : undefined,
              variantId: row.variantId ? String(row.variantId) : undefined,
              vendorId: row.vendorId ? String(row.vendorId) : undefined,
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

// ─── Ledger ──────────────────────────────────────────────────────────────────

export const listFirestoreLedgerEntries = async (vendorId?: string): Promise<VendorLedgerEntry[]> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");
  const col = collection(fs, VENDOR_LEDGER_COLLECTION);
  const q = vendorId
    ? query(col, where("vendorId", "==", vendorId), orderBy("date", "desc"))
    : query(col, orderBy("date", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapLedgerEntry(d.id, d.data() as Record<string, unknown>));
};

// ─── Billing Transactions (read-only for accounting) ─────────────────────────

export const listAccountingTransactions = async (vendorId?: string): Promise<TransactionRecord[]> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");
  const col = collection(fs, BILLING_TRANSACTIONS_COLLECTION);
  const q = vendorId
    ? query(col, where("vendorId", "==", vendorId), orderBy("transactionDate", "desc"))
    : query(col, orderBy("transactionDate", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapTransaction(d.id, d.data() as Record<string, unknown>));
};

// ─── Vendor Invoices ──────────────────────────────────────────────────────────

export const listFirestoreVendorInvoices = async (vendorId?: string): Promise<VendorInvoice[]> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");
  const col = collection(fs, VENDOR_INVOICES_COLLECTION);
  const q = vendorId
    ? query(col, where("vendorId", "==", vendorId), orderBy("periodStart", "desc"))
    : query(col, orderBy("periodStart", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapVendorInvoice(d.id, d.data() as Record<string, unknown>));
};

export const lockFirestoreVendorInvoice = async (invoiceId: string): Promise<void> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");
  await updateDoc(doc(fs, VENDOR_INVOICES_COLLECTION, invoiceId), { status: "locked", lockedAt: nowIso() });
};

// ─── Company Invoices ─────────────────────────────────────────────────────────

export const listFirestoreCompanyInvoices = async (): Promise<CompanyInvoice[]> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");
  const snap = await getDocs(query(collection(fs, COMPANY_INVOICES_COLLECTION), orderBy("periodStart", "desc")));
  return snap.docs.map((d) => mapCompanyInvoice(d.id, d.data() as Record<string, unknown>));
};

export const lockFirestoreCompanyInvoice = async (invoiceId: string): Promise<void> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");
  await updateDoc(doc(fs, COMPANY_INVOICES_COLLECTION, invoiceId), { status: "locked", lockedAt: nowIso() });
};

// ─── Item-level split extraction ─────────────────────────────────────────────

interface ItemSplit {
  vendorId?: string;
  vendorBase: number;
  vendorGst: number;
  vendorTotal: number;
  companyBase: number;
  companyGst: number;
  companyTotal: number;
}

/**
 * Extracts per-item revenue splits from a transaction.
 * New records (items[0].vendorBase is defined): reads directly from item-level split data.
 * Old records (no item-level splits): synthesizes from transaction-level fields for backward compat.
 */
const extractItemSplits = (txn: TransactionRecord): ItemSplit[] => {
  // New format: items have per-item split data
  if (Array.isArray(txn.items) && txn.items.length > 0 && txn.items[0].vendorBase !== undefined) {
    return txn.items.map((item) => ({
      vendorId:     item.vendorId,
      vendorBase:   item.vendorBase   ?? 0,
      vendorGst:    item.vendorGst    ?? 0,
      vendorTotal:  item.vendorTotal  ?? 0,
      companyBase:  item.companyBase  ?? 0,
      companyGst:   item.companyGst   ?? 0,
      companyTotal: item.companyTotal ?? 0,
    }));
  }

  // Old format: synthesize from transaction-level fields
  if (txn.vendorId && txn.vendorTotal !== undefined) {
    return [{
      vendorId:     txn.vendorId,
      vendorBase:   txn.vendorBase  ?? 0,
      vendorGst:    txn.vendorGst   ?? 0,
      vendorTotal:  txn.vendorTotal ?? 0,
      companyBase:  txn.companyBase  ?? 0,
      companyGst:   txn.companyGst   ?? 0,
      companyTotal: txn.companyTotal ?? 0,
    }];
  }

  // Pure company transaction
  return [{
    vendorId:    undefined,
    vendorBase:  0,
    vendorGst:   0,
    vendorTotal: 0,
    companyBase:  txn.baseAmount  ?? 0,
    companyGst:   txn.gstAmount   ?? 0,
    companyTotal: txn.companyTotal ?? txn.totalAmount,
  }];
};

// ─── Weekly Invoice Generation ────────────────────────────────────────────────

/**
 * Generates (or refreshes) vendor + company invoices for the given week.
 * Vendor amounts are computed directly from billingTransactions (vendorTotal field),
 * NOT from the ledger — so backfilled/corrected records are always reflected.
 * Locked invoices are never overwritten.
 */
export const generateFirestoreWeeklyInvoices = async (
  forDate: Date = new Date()
): Promise<{ vendorInvoices: VendorInvoice[]; companyInvoice: CompanyInvoice }> => {
  const fs = getFs();
  if (!fs) throw new Error("Firestore not configured.");

  const periodStart = getPeriodStart(forDate);
  const periodEnd = getPeriodEnd(periodStart);
  const startIso = `${periodStart}T00:00:00.000Z`;
  const endIso = `${periodEnd}T23:59:59.999Z`;

  // Load all billing transactions for this period
  const col = collection(fs, BILLING_TRANSACTIONS_COLLECTION);
  const txnsSnap = await getDocs(
    query(col, where("transactionDate", ">=", startIso), where("transactionDate", "<=", endIso))
  );
  const txns = txnsSnap.docs.map((d) => mapTransaction(d.id, d.data() as Record<string, unknown>));

  const now = nowIso();

  // Check which vendor invoices are already locked for this period
  const existingVendorSnap = await getDocs(
    query(collection(fs, VENDOR_INVOICES_COLLECTION), where("periodStart", "==", periodStart))
  );
  const lockedVendorIds = new Set<string>();
  existingVendorSnap.docs.forEach((d) => {
    const data = d.data() as Record<string, unknown>;
    if (data.status === "locked") lockedVendorIds.add(String(data.vendorId ?? ""));
  });

  // ── Aggregate item splits across all transactions ─────────────────────────
  // vendorAccumulator: keyed by vendorId — accumulates totals and unique transaction IDs
  const vendorAccumulator = new Map<string, {
    totalBase: number;
    totalGst: number;
    totalAmount: number;
    txnIds: Set<string>;
    entriesByTxn: Map<string, VendorLedgerEntry>;  // one entry per (txnId, vendorId)
  }>();

  let companyOwnedBase = 0, companyOwnedGst = 0;
  let companyShareBase = 0, companyShareGst = 0;
  const byVendor: Record<string, number> = {};
  const byLocation: Record<string, number> = {};
  const allTxnIds = new Set<string>();

  for (const txn of txns) {
    allTxnIds.add(txn.id);
    const splits = extractItemSplits(txn);

    // Per-transaction vendor totals (for building one ledger entry per txn per vendor)
    const txnVendorMap = new Map<string, { vBase: number; vGst: number; vTotal: number }>();

    for (const split of splits) {
      if (split.vendorId && split.vendorTotal > 0) {
        // Vendor item — accumulate to vendor totals
        if (!vendorAccumulator.has(split.vendorId)) {
          vendorAccumulator.set(split.vendorId, { totalBase: 0, totalGst: 0, totalAmount: 0, txnIds: new Set(), entriesByTxn: new Map() });
        }
        const acc = vendorAccumulator.get(split.vendorId)!;
        acc.totalBase   += split.vendorBase;
        acc.totalGst    += split.vendorGst;
        acc.totalAmount += split.vendorTotal;
        acc.txnIds.add(txn.id);

        // Accumulate per-txn totals for this vendor (for single ledger entry per txn)
        const txnTotals = txnVendorMap.get(split.vendorId) ?? { vBase: 0, vGst: 0, vTotal: 0 };
        txnTotals.vBase  += split.vendorBase;
        txnTotals.vGst   += split.vendorGst;
        txnTotals.vTotal += split.vendorTotal;
        txnVendorMap.set(split.vendorId, txnTotals);

        // Company's share from this vendor item
        companyShareBase += split.companyBase;
        companyShareGst  += split.companyGst;
        byVendor[split.vendorId] = (byVendor[split.vendorId] ?? 0) + split.companyTotal;
      } else {
        // Company-owned item
        companyOwnedBase += split.companyBase;
        companyOwnedGst  += split.companyGst;
      }
    }

    // Build one ledger entry per (txnId, vendorId) and attach to the accumulator
    for (const [vid, totals] of txnVendorMap.entries()) {
      const acc = vendorAccumulator.get(vid);
      if (!acc) continue;
      acc.entriesByTxn.set(txn.id, {
        id: `le-${txn.id}-${vid}`,
        vendorId: vid,
        vendorBase: totals.vBase,
        vendorGst: totals.vGst,
        amount: totals.vTotal,
        type: "credit" as const,
        referenceId: txn.id,
        invoiceNumber: txn.invoiceNumber,
        locationId: txn.locationId,
        date: txn.transactionDate,
        createdAt: txn.createdAt ?? txn.transactionDate
      });
    }

    // byLocation: company earnings per location
    if (txn.locationId) {
      const locCompany = splits.reduce((s, sp) => s + sp.companyTotal, 0);
      byLocation[txn.locationId] = (byLocation[txn.locationId] ?? 0) + locCompany;
    }
  }

  // ── Generate vendor invoices ───────────────────────────────────────────────
  const generatedVendorInvoices: VendorInvoice[] = [];

  for (const [vendorId, acc] of vendorAccumulator.entries()) {
    if (lockedVendorIds.has(vendorId)) continue;

    const invoiceId = `vi-${periodStart}-${vendorId}`;
    const invoice: VendorInvoice = {
      id: invoiceId,
      vendorId,
      periodStart,
      periodEnd,
      totalBase:   acc.totalBase,
      totalGst:    acc.totalGst,
      totalAmount: acc.totalAmount,
      transactionCount: acc.txnIds.size,
      entries: [...acc.entriesByTxn.values()],
      status: "draft",
      generatedAt: now
    };
    await setDoc(doc(fs, VENDOR_INVOICES_COLLECTION, invoiceId), invoice);
    generatedVendorInvoices.push(invoice);
  }

  // ── Company invoice ────────────────────────────────────────────────────────
  const companyInvoiceId = `ci-${periodStart}`;
  const existingCompanySnap = await getDocs(
    query(collection(fs, COMPANY_INVOICES_COLLECTION), where("periodStart", "==", periodStart))
  );
  const companyLocked = existingCompanySnap.docs.some(
    (d) => (d.data() as Record<string, unknown>).status === "locked"
  );

  let companyInvoice: CompanyInvoice;
  if (companyLocked) {
    companyInvoice = mapCompanyInvoice(
      companyInvoiceId,
      existingCompanySnap.docs[0].data() as Record<string, unknown>
    );
  } else {
    const companyOwnedTotal = companyOwnedBase + companyOwnedGst;
    const companyShareTotal = companyShareBase + companyShareGst;
    companyInvoice = {
      id: companyInvoiceId,
      periodStart,
      periodEnd,
      companyOwnedBase,
      companyOwnedGst,
      companyOwnedTotal,
      companyShareBase,
      companyShareGst,
      companyShareTotal,
      totalAmount: companyOwnedTotal + companyShareTotal,
      transactionCount: allTxnIds.size,
      byVendor,
      byLocation,
      status: "draft",
      generatedAt: now
    };
    await setDoc(doc(fs, COMPANY_INVOICES_COLLECTION, companyInvoiceId), companyInvoice);
  }

  return { vendorInvoices: generatedVendorInvoices, companyInvoice };
};

// ─── Settlement Summary ───────────────────────────────────────────────────────

export interface VendorSettlementSummary {
  vendorId: string;
  vendorName?: string;
  totalBase: number;
  totalGst: number;
  totalEarned: number;
  totalTransactions: number;
  pendingInvoices: number;
  lockedInvoices: number;
}

/**
 * Derives settlement data directly from billing transactions (source of truth),
 * then overlays invoice lock status from vendorInvoices collection.
 */
export const getFirestoreVendorSettlements = async (): Promise<VendorSettlementSummary[]> => {
  const [txns, invoices] = await Promise.all([
    listAccountingTransactions(),         // all transactions
    listFirestoreVendorInvoices()         // invoice status only
  ]);

  const byVendor: Record<string, VendorSettlementSummary> = {};
  // Track unique transaction IDs per vendor to count distinct billing invoices
  const txnSetByVendor: Record<string, Set<string>> = {};

  // Aggregate using item-level splits (handles mixed vendor/company transactions)
  for (const txn of txns) {
    const splits = extractItemSplits(txn);
    for (const split of splits) {
      if (!split.vendorId || split.vendorTotal <= 0) continue;
      const vid = split.vendorId;
      if (!byVendor[vid]) {
        byVendor[vid] = { vendorId: vid, totalBase: 0, totalGst: 0, totalEarned: 0, totalTransactions: 0, pendingInvoices: 0, lockedInvoices: 0 };
        txnSetByVendor[vid] = new Set();
      }
      byVendor[vid].totalBase   += split.vendorBase;
      byVendor[vid].totalGst    += split.vendorGst;
      byVendor[vid].totalEarned += split.vendorTotal;
      txnSetByVendor[vid].add(txn.id);
    }
  }
  // Set transaction count from unique transaction sets
  for (const vid of Object.keys(byVendor)) {
    byVendor[vid].totalTransactions = txnSetByVendor[vid]?.size ?? 0;
  }

  // Overlay invoice statuses
  invoices.forEach((inv) => {
    if (!byVendor[inv.vendorId]) {
      byVendor[inv.vendorId] = { vendorId: inv.vendorId, vendorName: inv.vendorName, totalBase: 0, totalGst: 0, totalEarned: 0, totalTransactions: 0, pendingInvoices: 0, lockedInvoices: 0 };
    }
    if (inv.vendorName) byVendor[inv.vendorId].vendorName = inv.vendorName;
    if (inv.status === "locked") byVendor[inv.vendorId].lockedInvoices += 1;
    else byVendor[inv.vendorId].pendingInvoices += 1;
  });

  return Object.values(byVendor).sort((a, b) => b.totalEarned - a.totalEarned);
};
