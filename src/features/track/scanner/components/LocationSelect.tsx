import { motion } from "framer-motion";
import { SCANNER_LOCATIONS, ScannerLocation } from "../types/scanner.types";

interface LocationSelectProps {
  selectedLocation: ScannerLocation | null;
  onSelect: (location: ScannerLocation) => void;
}

export const LocationSelect = ({ selectedLocation, onSelect }: LocationSelectProps) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex min-h-[45vh] flex-col justify-center gap-6"
    >
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#FF8F66]/70">Track Scanner</p>
        <h2 className="mt-3 text-3xl font-semibold text-white">Select Location</h2>
        <p className="mt-2 text-sm text-white/50">Choose the operating location before starting or joining the day&apos;s shift.</p>
      </div>

      <div className="grid gap-3">
        {SCANNER_LOCATIONS.map((location) => {
          const active = selectedLocation === location;
          return (
            <button
              key={location}
              type="button"
              onClick={() => onSelect(location)}
              className={`rounded-2xl border px-5 py-4 text-left transition-all ${
                active
                  ? "border-[#FF6B35]/60 bg-[#FF6B35]/12 shadow-lg shadow-[#FF6B35]/15"
                  : "border-white/10 bg-[#1A1A2E]/80 hover:border-[#FF6B35]/35 hover:bg-white/10"
              }`}
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-lg font-semibold text-white">{location}</p>
                  <p className="mt-1 text-xs text-white/45">Location-specific shifts and scan history are managed independently.</p>
                </div>
                <span className={`text-sm font-medium ${active ? "text-[#FF8F66]" : "text-white/40"}`}>
                  {active ? "Selected" : "Choose"}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
};
