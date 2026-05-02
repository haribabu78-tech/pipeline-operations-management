// A² Scanner — Firestore-based Billing Lookup & Serial Validation
// Reads from billingTransactions, generates serial entries from items,
// and atomically marks them as used via runTransaction.

import {
  collection,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where
} from "firebase/firestore";
import { initializeFirestore } from "../../../../lib/firebase";
import { ensureFirebaseAuthForStorage } from "../../../../lib/firebase-auth";
import { BillLookupResult, ScanSerialItem } from "../types/scanner.types";

const BILLING_COLLECTION = "billingTransactions";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface RawItem {
  itemName?: string;
  quantity?: number;
  unitPrice?: number;
}

interface StoredSerial {
  serialId?: string;
  itemName?: string;
  unitPrice?: number;
  status?: string;
  usedAt?: string;
  usedBy?: string;
}

/** Expand billing items into individual serial entries (one per unit). */
const itemsToSerials = (items: RawItem[]): ScanSerialItem[] => {
  const serials: ScanSerialItem[] = [];
  items.forEach((item, idx) => {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    for (let unit = 0; unit < qty; unit++) {
      serials.push({
        serialId: `item-${idx}-unit-${unit}`,
        itemName: String(item.itemName ?? "Item"),
        unitPrice: Math.max(0, Number(item.unitPrice) || 0),
        status: "valid"
      });
    }
  });
  return serials;
};

/** Merge generated serials with any persisted usage data. */
const mergeWithStored = (generated: ScanSerialItem[], stored: StoredSerial[]): ScanSerialItem[] => {
  if (stored.length === 0) return generated;
  const map = new Map(stored.map((s) => [s.serialId, s]));
  return generated.map((s) => {
    const existing = map.get(s.serialId);
    if (existing?.status === "used") {
      return { ...s, status: "used" as const, usedAt: existing.usedAt, usedBy: existing.usedBy };
    }
    return s;
  });
};

// ---------------------------------------------------------------------------
// lookupBill — fetch a billing transaction and return scannable serials
// ---------------------------------------------------------------------------

export const lookupBill = async (billingId: string): Promise<BillLookupResult> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) throw new Error("Firestore not available.");

  let matchedId: string | null = null;
  let matchedData: DocumentData | null = null;

  // 1. Direct document lookup by ID
  const directSnap = await getDoc(doc(db, BILLING_COLLECTION, billingId));
  if (directSnap.exists()) {
    matchedId = directSnap.id;
    matchedData = directSnap.data()!;
  }

  // 2. Fallback: query by invoiceNumber
  if (!matchedData) {
    const byInvoice = await getDocs(
      query(collection(db, BILLING_COLLECTION), where("invoiceNumber", "==", billingId))
    );
    if (!byInvoice.empty) {
      const first = byInvoice.docs[0];
      matchedId = first.id;
      matchedData = first.data();
    }
  }

  if (!matchedId || !matchedData) {
    throw new Error("Invalid or not found in system.");
  }

  const items: RawItem[] = Array.isArray(matchedData.items) ? matchedData.items : [];
  const generated = itemsToSerials(items);
  const stored: StoredSerial[] = Array.isArray(matchedData.serials) ? matchedData.serials : [];
  const serials = mergeWithStored(generated, stored);

  return {
    billingId: matchedId,
    customerName: matchedData.customerName ? String(matchedData.customerName) : undefined,
    invoiceNumber: matchedData.invoiceNumber ? String(matchedData.invoiceNumber) : undefined,
    serials
  };
};

// ---------------------------------------------------------------------------
// validateSerials — atomically mark selected serials as "used" in Firestore
// ---------------------------------------------------------------------------

export const validateSerials = async (
  billingId: string,
  selectedIds: string[],
  userName: string
): Promise<void> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) throw new Error("Firestore not available.");

  const docRef = doc(db, BILLING_COLLECTION, billingId);
  const selectedSet = new Set(selectedIds);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists()) throw new Error(`Transaction ${billingId} not found.`);

    const data = snap.data();
    const items: RawItem[] = Array.isArray(data.items) ? data.items : [];
    const stored: StoredSerial[] = Array.isArray(data.serials) ? data.serials : [];
    const storedMap = new Map(stored.map((s) => [s.serialId, s]));

    // Build the complete serials array with updates applied
    const updatedSerials: StoredSerial[] = [];

    items.forEach((item, idx) => {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      for (let unit = 0; unit < qty; unit++) {
        const serialId = `item-${idx}-unit-${unit}`;
        const existing = storedMap.get(serialId);

        if (selectedSet.has(serialId)) {
          // Prevent double-use
          if (existing?.status === "used") {
            throw new Error(`"${item.itemName ?? "Item"}" (unit ${unit + 1}) has already been used.`);
          }
          updatedSerials.push({
            serialId,
            itemName: String(item.itemName ?? "Item"),
            unitPrice: Math.max(0, Number(item.unitPrice) || 0),
            status: "used",
            usedAt: new Date().toISOString(),
            usedBy: userName
          });
        } else {
          // Keep existing state or default to valid
          updatedSerials.push(
            existing ?? {
              serialId,
              itemName: String(item.itemName ?? "Item"),
              unitPrice: Math.max(0, Number(item.unitPrice) || 0),
              status: "valid"
            }
          );
        }
      }
    });

    tx.update(docRef, { serials: updatedSerials, updatedAt: serverTimestamp() });
  });
};
