// A² Scanner — useScannerApi hook

import { useCallback, useState } from "react";
import { BillLookupResult, ScanSerialItem } from "../types/scanner.types";
import { lookupBill, validateSerials } from "../services/scannerApi";
import { completeScan, createPendingScan } from "../services/firestoreScans";

type Phase = "idle" | "loading" | "result" | "updating" | "done" | "error";

export interface ScanMeta {
  scannedBy: string;
  location: string;
  shiftStartedBy: string;
}

interface ScannerApiState {
  phase: Phase;
  result: BillLookupResult | null;
  errorMsg: string | null;
  pendingScanId: string | null;
}

interface UseScannerApiReturn extends ScannerApiState {
  fetchBill: (billingId: string, meta: ScanMeta) => Promise<void>;
  submitUpdate: (selected: ScanSerialItem[], meta: ScanMeta) => Promise<void>;
  reset: () => void;
}

export const useScannerApi = (): UseScannerApiReturn => {
  const [state, setState] = useState<ScannerApiState>({
    phase: "idle",
    result: null,
    errorMsg: null,
    pendingScanId: null
  });

  const fetchBill = useCallback(async (billingId: string, meta: ScanMeta) => {
    setState({ phase: "loading", result: null, errorMsg: null, pendingScanId: null });
    try {
      const res = await lookupBill(billingId.trim());
      if (res.serials.length === 0) {
        setState({ phase: "error", result: null, errorMsg: "No items found for this Billing ID.", pendingScanId: null });
        return;
      }

      const scanId = await createPendingScan({
        billingId: res.billingId,
        location: meta.location,
        scannedBy: meta.scannedBy,
        shiftStartedBy: meta.shiftStartedBy,
        serials: []
      });

      setState({ phase: "result", result: res, errorMsg: null, pendingScanId: scanId });
    } catch (err) {
      setState({
        phase: "error",
        result: null,
        errorMsg: err instanceof Error ? err.message : "Failed to fetch billing details.",
        pendingScanId: null
      });
    }
  }, []);

  const submitUpdate = useCallback(
    async (selected: ScanSerialItem[], meta: ScanMeta) => {
      if (!state.result || selected.length === 0) return;

      const { billingId } = state.result;
      const selectedIds = selected.map((s) => s.serialId);

      setState((prev) => ({ ...prev, phase: "updating" }));

      try {
        await validateSerials(billingId, selectedIds, meta.scannedBy);

        if (state.pendingScanId) {
          await completeScan(state.pendingScanId, meta.scannedBy, selectedIds);
        } else {
          console.warn("[Scanner] No pending scan ID — skipping Firestore completion for billing:", billingId);
        }

        setState((prev) => ({ ...prev, phase: "done" }));
      } catch (err) {
        setState((prev) => ({
          ...prev,
          phase: "error",
          errorMsg: err instanceof Error ? err.message : "Update failed."
        }));
      }
    },
    [state.result, state.pendingScanId]
  );

  const reset = useCallback(() => {
    setState({ phase: "idle", result: null, errorMsg: null, pendingScanId: null });
  }, []);

  return { ...state, fetchBill, submitUpdate, reset };
};
