// A² Scanner — ScanDetails.tsx
// Shows fetched billing details and handles batch selection + update

import { useState, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { BillLookupResult, ScanSerialItem } from "./types/scanner.types";
import { ScanResultCard } from "./components/ScanResultCard";
import { SerialSelector } from "./components/SerialSelector";

interface ScanDetailsProps {
  result: BillLookupResult;
  isUpdating: boolean;
  isSuccess: boolean;
  onSubmit: (selected: ScanSerialItem[]) => void;
  onReset: () => void;
}

export const ScanDetails = ({
  result,
  isUpdating,
  isSuccess,
  onSubmit,
  onReset,
}: ScanDetailsProps) => {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const validSerials = useMemo(
    () => result.serials.filter((s) => s.status === "valid"),
    [result.serials]
  );

  const getKey = (s: ScanSerialItem) => s.serialId;

  const toggleItem = useCallback((item: ScanSerialItem) => {
    const key = getKey(item);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelected(new Set(validSerials.map(getKey)));
  }, [validSerials]);

  const deselectAll = useCallback(() => setSelected(new Set()), []);

  const selectedItems = useMemo(
    () => validSerials.filter((s) => selected.has(getKey(s))),
    [validSerials, selected]
  );

  if (isSuccess) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-[#00C853]/30 bg-[#00C853]/10 py-12 text-center"
      >
        <div className="flex size-16 items-center justify-center rounded-full bg-[#00C853]/20">
          <span className="text-3xl">✅</span>
        </div>
        <div>
          <p className="text-lg font-bold text-[#00C853]">Scan Validated!</p>
          <p className="mt-1 text-sm text-white/50">
            {selectedItems.length || "—"} serial(s) updated and logged.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="mt-2 rounded-xl bg-gradient-to-r from-[#FF6B35] to-[#FF8F66] px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#FF6B35]/25 active:scale-95"
        >
          Scan Another
        </button>
      </motion.div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-lg font-bold text-white">Booking Details</h3>
          <p className="text-sm text-white/50">
            {result.customerName ? (
              <span className="text-white/70">{result.customerName} — </span>
            ) : null}
            <span className="font-mono text-[#FF8F66]">{result.invoiceNumber ?? result.billingId}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/50 transition-colors hover:text-white/70"
        >
          ← Back
        </button>
      </div>

      {/* Selector controls */}
      <SerialSelector
        total={result.serials.length}
        validCount={validSerials.length}
        selectedCount={selected.size}
        onSelectAll={selectAll}
        onDeselectAll={deselectAll}
      />

      {/* Serial items */}
      <div className="flex flex-col gap-2">
        <AnimatePresence>
          {result.serials.map((item) => (
            <ScanResultCard
              key={getKey(item)}
              item={item}
              selected={selected.has(getKey(item))}
              onToggle={() => toggleItem(item)}
              disabled={isUpdating}
            />
          ))}
        </AnimatePresence>
      </div>

      {/* Submit */}
      {validSerials.length > 0 && (
        <motion.button
          type="button"
          disabled={selected.size === 0 || isUpdating}
          onClick={() => onSubmit(selectedItems)}
          whileTap={{ scale: 0.98 }}
          className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF6B35] to-[#FF8F66] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#FF6B35]/25 transition-all hover:shadow-[#FF6B35]/40 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isUpdating ? (
            <>
              <svg className="size-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Validating...
            </>
          ) : (
            `Validate ${selected.size} Serial${selected.size !== 1 ? "s" : ""}`
          )}
        </motion.button>
      )}
    </div>
  );
};
