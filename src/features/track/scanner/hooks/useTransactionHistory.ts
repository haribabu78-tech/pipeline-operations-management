// A² Scanner — useTransactionHistory hook
// Subscribes to billingTransactions and returns them classified as pending/completed
// based on whether all serials have been marked "used".

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query } from "firebase/firestore";
import { initializeFirestore } from "../../../../lib/firebase";
import { ScannerLocation, SCANNER_LOCATION_BRANCH_IDS } from "../types/scanner.types";

const BILLING_COLLECTION = "billingTransactions";

export interface TransactionHistoryRecord {
  id: string;
  invoiceNumber?: string;
  customerName?: string;
  customerPhone?: string;
  totalAmount?: number;
  transactionDate?: string;
  createdAt?: string;
  createdByName?: string;
  items: Array<{ itemName: string; quantity: number; unitPrice: number }>;
  serials: Array<{ serialId: string; status: string; usedBy?: string; usedAt?: string }>;
  totalSerials: number;
  usedSerials: number;
  status: "pending" | "completed";
}

interface RawDoc {
  id?: string;
  invoiceNumber?: string;
  customerName?: string;
  customerPhone?: string;
  totalAmount?: number;
  transactionDate?: string;
  createdAt?: string;
  createdByName?: string;
  branchId?: string | number;
  items?: Array<{ itemName?: string; quantity?: number; unitPrice?: number }>;
  serials?: Array<{ serialId?: string; status?: string; usedBy?: string; usedAt?: string }>;
}

const getTodayPrefix = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const mapDoc = (docId: string, raw: RawDoc): TransactionHistoryRecord => {
  const items = (raw.items ?? []).map((it) => ({
    itemName: String(it.itemName ?? "Item"),
    quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
    unitPrice: Math.max(0, Number(it.unitPrice) || 0)
  }));

  const totalSerials = items.reduce((sum, it) => sum + it.quantity, 0);

  const serials = (raw.serials ?? []).map((s) => ({
    serialId: String(s.serialId ?? ""),
    status: String(s.status ?? "valid"),
    usedBy: s.usedBy,
    usedAt: s.usedAt
  }));

  const usedSerials = serials.filter((s) => s.status === "used").length;
  const status: "pending" | "completed" = usedSerials >= totalSerials && totalSerials > 0 ? "completed" : "pending";

  return {
    id: docId,
    invoiceNumber: raw.invoiceNumber,
    customerName: raw.customerName,
    customerPhone: raw.customerPhone,
    totalAmount: raw.totalAmount,
    transactionDate: raw.transactionDate,
    createdAt: raw.createdAt,
    createdByName: raw.createdByName,
    items,
    serials,
    totalSerials,
    usedSerials,
    status
  };
};

export const useTransactionHistory = (
  location: ScannerLocation | null,
  statusFilter: "pending" | "completed"
) => {
  const [allRecords, setAllRecords] = useState<TransactionHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!location) {
      setAllRecords([]);
      setLoading(false);
      return;
    }

    const db = initializeFirestore();
    if (!db) {
      setError("Firestore not available.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const q = query(collection(db, BILLING_COLLECTION));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const branchId = SCANNER_LOCATION_BRANCH_IDS[location];
        const records = snapshot.docs
          .map((d) => mapDoc(d.id, d.data() as RawDoc))
          .filter((r) => {
            // Location filter (client-side)
            const raw = snapshot.docs.find((d) => d.id === r.id)?.data() as RawDoc | undefined;
            if (raw?.branchId != null) {
              return String(raw.branchId) === branchId;
            }
            return true;
          });

        setAllRecords(records);
        setLoading(false);
      },
      (err) => {
        setError(err.message || "Failed to load transactions.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [location]);

  const records = useMemo(
    () => allRecords
      .filter((r) => r.status === statusFilter)
      .sort((a, b) => {
        const dateA = a.transactionDate ?? a.createdAt ?? "";
        const dateB = b.transactionDate ?? b.createdAt ?? "";
        return dateB.localeCompare(dateA);
      }),
    [allRecords, statusFilter]
  );

  return { records, loading, error };
};

/** Utility to filter records to today only. */
export const filterToday = (records: TransactionHistoryRecord[]): TransactionHistoryRecord[] => {
  const prefix = getTodayPrefix();
  return records.filter((r) => {
    const dateStr = r.transactionDate ?? r.createdAt;
    return dateStr?.startsWith(prefix);
  });
};
