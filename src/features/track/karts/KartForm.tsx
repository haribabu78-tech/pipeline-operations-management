import { FormEvent, useEffect, useState } from "react";
import {
  KartCondition,
  KartEngineStatus,
  KartRecord,
  KartStatus
} from "../services/kartService";
import { SCANNER_LOCATIONS, ScannerLocation } from "../scanner/types/scanner.types";

const STATUS_OPTIONS: Array<{ value: KartStatus; label: string }> = [
  { value: "available", label: "Available" },
  { value: "under_repair", label: "Under Repair" }
];

const CONDITION_OPTIONS: Array<{ value: KartCondition; label: string }> = [
  { value: "good", label: "Good" },
  { value: "damaged", label: "Damaged" }
];

const ENGINE_OPTIONS: Array<{ value: KartEngineStatus; label: string }> = [
  { value: "working", label: "Working" },
  { value: "engine_fail", label: "Engine Fail" }
];

interface KartFormValues {
  kartNumber: string;
  location: ScannerLocation;
  condition: KartCondition;
  engineStatus: KartEngineStatus;
  status: KartStatus;
}

export const KartForm = ({
  open,
  initialKart,
  selectedLocation,
  submitting,
  onClose,
  onSubmit
}: {
  open: boolean;
  initialKart: KartRecord | null;
  selectedLocation: ScannerLocation;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (values: KartFormValues) => Promise<void>;
}) => {
  const [values, setValues] = useState<KartFormValues>({
    kartNumber: "",
    location: selectedLocation,
    condition: "good",
    engineStatus: "working",
    status: "available"
  });

  useEffect(() => {
    if (!open) {
      return;
    }

    setValues(
      initialKart
        ? {
            kartNumber: initialKart.kartNumber,
            location: initialKart.location,
            condition: initialKart.condition,
            engineStatus: initialKart.engineStatus,
            status: initialKart.status
          }
        : {
            kartNumber: "",
            location: selectedLocation,
            condition: "good",
            engineStatus: "working",
            status: "available"
          }
    );
  }, [initialKart, open, selectedLocation]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onSubmit(values);
  };

  return (
    <div className="fixed inset-0 z-50 flex min-h-screen items-center justify-center bg-gray-900/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-700 dark:bg-[#0F0F1A]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#FF8F66]/80">
              {initialKart ? "Update Kart" : "Add Kart"}
            </p>
            <h3 className="mt-2 text-2xl font-semibold text-gray-900 dark:text-white">
              {initialKart ? initialKart.kartNumber : "New Kart"}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:border-gray-300 hover:text-gray-900 disabled:opacity-50 dark:border-gray-700 dark:text-white/60 dark:hover:text-white"
          >
            Close
          </button>
        </div>

        <form className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(event) => void handleSubmit(event)}>
          <label className="flex flex-col gap-2 sm:col-span-2">
            <span className="text-sm font-medium text-gray-700 dark:text-white/80">Kart Number</span>
            <input
              value={values.kartNumber}
              onChange={(event) => setValues((current) => ({ ...current, kartNumber: event.target.value }))}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-[#FF6B35] dark:border-gray-700 dark:bg-[#1A1A2E] dark:text-white"
              placeholder="KART-12"
              required
            />
          </label>

          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-gray-700 dark:text-white/80">Location</span>
            <select
              value={values.location}
              onChange={(event) => setValues((current) => ({ ...current, location: event.target.value as ScannerLocation }))}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-[#FF6B35] dark:border-gray-700 dark:bg-[#1A1A2E] dark:text-white"
            >
              {SCANNER_LOCATIONS.map((location) => (
                <option key={location} value={location}>
                  {location}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-gray-700 dark:text-white/80">Condition</span>
            <select
              value={values.condition}
              onChange={(event) => setValues((current) => ({ ...current, condition: event.target.value as KartCondition }))}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-[#FF6B35] dark:border-gray-700 dark:bg-[#1A1A2E] dark:text-white"
            >
              {CONDITION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-gray-700 dark:text-white/80">Engine Status</span>
            <select
              value={values.engineStatus}
              onChange={(event) => setValues((current) => ({ ...current, engineStatus: event.target.value as KartEngineStatus }))}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-[#FF6B35] dark:border-gray-700 dark:bg-[#1A1A2E] dark:text-white"
            >
              {ENGINE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-gray-700 dark:text-white/80">Status</span>
            <select
              value={values.status}
              onChange={(event) => setValues((current) => ({ ...current, status: event.target.value as KartStatus }))}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-[#FF6B35] dark:border-gray-700 dark:bg-[#1A1A2E] dark:text-white"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm font-medium text-gray-600 hover:border-gray-300 hover:text-gray-900 disabled:opacity-50 dark:border-gray-700 dark:text-white/60 dark:hover:text-white sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#FF6B35] px-4 py-3 text-sm font-medium text-white transition hover:bg-[#FF8F66] disabled:opacity-50 sm:w-auto"
            >
              {submitting ? "Saving..." : initialKart ? "Update Kart" : "Add Kart"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
