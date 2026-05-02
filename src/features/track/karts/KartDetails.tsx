import { KartRecord } from "../services/kartService";

const labelize = (value: string): string =>
  value
    .split("_")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");

export const KartDetails = ({
  open,
  kart,
  onClose
}: {
  open: boolean;
  kart: KartRecord | null;
  onClose: () => void;
}) => {
  if (!open || !kart) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex min-h-screen items-center justify-center bg-gray-900/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-5xl rounded-3xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-700 dark:bg-[#0F0F1A]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#FF8F66]/80">Kart Details</p>
            <h3 className="mt-2 text-2xl font-semibold text-gray-900 dark:text-white">{kart.kartNumber}</h3>
            <p className="mt-2 text-sm text-gray-600 dark:text-white/60">
              Condition: {labelize(kart.condition)} | Engine: {labelize(kart.engineStatus)} | Status: {labelize(kart.status)}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-white/60 dark:hover:text-white"
          >
            Close
          </button>
        </div>


      </div>
    </div>
  );
};
