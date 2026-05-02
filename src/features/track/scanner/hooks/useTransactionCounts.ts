// A² Scanner — useTransactionCounts hook
// Subscribes to billingTransactions and classifies each as pending or completed
// based on serial usage. Filters by branchId + today's date.

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query } from "firebase/firestore";
import { initializeFirestore } from "../../../../lib/firebase";
import { ScannerLocation, SCANNER_LOCATION_BRANCH_IDS } from "../types/scanner.types";

const BILLING_COLLECTION = "billingTransactions";

interface RawTransaction {
  branchId?: string | number;
  transactionDate?: string;
  createdAt?: string;
  items?: Array<{ quantity?: number }>;
  serials?: Array<{ status?: string }>;
}

export interface TransactionCounts {
  total: number;
  pending: number;
  completed: number;
  loading: boolean;
}

const getTodayPrefix = (): string => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const isTransactionCompleted = (tx: RawTransaction): boolean => {
  const items = tx.items ?? [];
  if (items.length === 0) return false;

  const expectedCount = items.reduce(
    (sum, item) => sum + Math.max(1, Math.floor(Number(item.quantity) || 1)),
    0
  );

  const serials = tx.serials ?? [];
  const usedCount = serials.filter((s) => s.status === "used").length;

  return usedCount >= expectedCount;
};

export const useTransactionCounts = (location: ScannerLocation | null): TransactionCounts => {
  const [transactions, setTransactions] = useState<RawTransaction[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!location) {
      setTransactions([]);
      setLoading(false);
      return;
    }

    const db = initializeFirestore();
    if (!db) {
      setLoading(false);
      return;
    }

    setLoading(true);

    // Fetch all billing transactions; filter by branchId + today client-side.
    const q = query(collection(db, BILLING_COLLECTION));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setTransactions(snapshot.docs.map((d) => d.data() as RawTransaction));
        setLoading(false);
      },
      () => {
        setTransactions([]);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [location]);

  const counts = useMemo(() => {
    if (!location) return { total: 0, pending: 0, completed: 0, loading };

    const todayPrefix = getTodayPrefix();
    const branchId = SCANNER_LOCATION_BRANCH_IDS[location];

    const todayTxns = transactions.filter((tx) => {
      // Date check: transactionDate or createdAt must be today
      const dateStr = tx.transactionDate ?? tx.createdAt;
      if (!dateStr || !dateStr.startsWith(todayPrefix)) return false;

      // Location check: if branchId exists on the doc, it must match
      if (tx.branchId != null) {
        return String(tx.branchId) === branchId;
      }

      // No branchId on doc — include it (single-location setup)
      return true;
    });

    let pending = 0;
    let completed = 0;

    for (const tx of todayTxns) {
      if (isTransactionCompleted(tx)) {
        completed++;
      } else {
        pending++;
      }
    }

    return { total: todayTxns.length, pending, completed, loading };
  }, [transactions, loading, location]);

  return counts;
};
