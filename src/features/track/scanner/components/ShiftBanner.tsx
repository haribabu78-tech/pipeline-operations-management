import { useEffect, useMemo, useState } from "react";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "../../../auth/auth-context";
import { initializeFirestore } from "../../../../lib/firebase";
import { ScannerLocation, Shift, ShiftParticipant } from "../types/scanner.types";

const canStartShift = (role: string): boolean => {
  const allowedRoles = ["owner", "admin", "track_marshall", "trackmarshall"];
  const normalizedRole = String(role ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return allowedRoles.includes(normalizedRole);
};

const formatJoinTime = (iso: string): string => {
  try {
    return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "-";
  }
};

const ShiftTeamDialog = ({
  open,
  participants,
  onClose
}: {
  open: boolean;
  participants: ShiftParticipant[];
  onClose: () => void;
}) => {
  if (!open) return null;

  const sorted = [...participants].sort(
    (a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime()
  );

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-700 dark:bg-[#0F0F1A]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-emerald-600 dark:text-[#7CFFB2]/70">
                  Today&apos;s Shift Team
                </p>
                <p className="mt-1 text-sm text-gray-500 dark:text-white/45">
                  {sorted.length} member{sorted.length !== 1 ? "s" : ""} joined
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-white/60 dark:hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="mt-4">
              {sorted.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400 dark:text-white/35">
                  No team members joined yet.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-gray-100 dark:divide-gray-800">
                  {sorted.map((p) => (
                    <div key={p.userId} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900 dark:text-white">{p.userName}</p>
                        <p className="text-xs text-gray-500 dark:text-white/40">{p.role}</p>
                      </div>
                      <span className="shrink-0 text-xs text-gray-400 dark:text-white/30">
                        {formatJoinTime(p.joinedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

export const ShiftBanner = ({
  shift,
  onChangeLocation
}: {
  shift: Shift;
  onChangeLocation: () => void;
}) => {
  const { session } = useAuth();
  const [now, setNow] = useState(() => Date.now());
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const endShiftDocument = async (payload: { endedBy?: string; autoClosed?: boolean }) => {
    const db = initializeFirestore();
    if (!db) {
      throw new Error("Firestore not available. Please try again.");
    }

    await updateDoc(doc(db, "shifts", shift.id), {
      active: false,
      endedAt: serverTimestamp(),
      ...(payload.endedBy ? { endedBy: payload.endedBy } : {}),
      ...(payload.autoClosed ? { autoClosed: true } : {})
    });
  };

  useEffect(() => {
    const today = new Date().toISOString().split("T")[0];
    if (shift.shiftDate === today) {
      return;
    }

    setEnding(true);
    setError(null);

    void endShiftDocument({ autoClosed: true })
      .catch((reason) => {
        setError(reason instanceof Error ? reason.message : "Failed to close old shift.");
      })
      .finally(() => {
        setEnding(false);
      });
  }, [shift.id, shift.shiftDate]);

  const startedAt = new Date(shift.startedAt).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit"
  });

  const canEndShift = useMemo(() => {
    const current = new Date(now);
    const hours = current.getHours();
    const minutes = current.getMinutes();
    return hours > 23 || (hours === 23 && minutes >= 30);
  }, [now]);

  const handleEndShift = async () => {
    if (!canEndShift || ending) {
      return;
    }

    setEnding(true);
    setError(null);

    try {
      await endShiftDocument({
        endedBy: session?.user.name?.trim() || "Track Staff"
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to end shift.");
      setEnding(false);
    }
  };

  const participantCount = shift.participants?.length ?? 0;

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-[#00C853]/20 dark:bg-[#00C853]/10"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="mt-1 inline-flex size-2.5 rounded-full bg-emerald-500 dark:bg-[#00C853]" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-emerald-600 dark:text-[#7CFFB2]">Shift Active</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-lg font-semibold text-gray-900 dark:text-white">{shift.location}</p>
                <button
                  type="button"
                  onClick={() => setTeamDialogOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-200 dark:border-[#00C853]/30 dark:bg-[#00C853]/15 dark:text-[#7CFFB2] dark:hover:bg-[#00C853]/25"
                >
                  Shift Team
                  {participantCount > 0 ? (
                    <span className="inline-flex size-4 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white dark:bg-[#00C853]">
                      {participantCount}
                    </span>
                  ) : null}
                </button>
              </div>
              <p className="mt-1 text-sm text-gray-600 dark:text-white/65">
                Started by {shift.startedBy} at {startedAt}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-stretch">
            <button
              type="button"
              onClick={onChangeLocation}
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-white/65 dark:hover:border-white/20 dark:hover:text-white"
            >
              Change Location
            </button>

            <button
              type="button"
              onClick={() => void handleEndShift()}
              disabled={!canEndShift || ending}
              title={canEndShift ? "End shift" : "End shift is only activated after 11:30 PM."}
              className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ending ? "Ending..." : "End Shift"}
            </button>
          </div>
        </div>

        {error ? <p className="mt-3 text-sm text-red-600 dark:text-red-200">{error}</p> : null}
      </motion.div>

      <ShiftTeamDialog
        open={teamDialogOpen}
        participants={shift.participants ?? []}
        onClose={() => setTeamDialogOpen(false)}
      />
    </>
  );
};

export const NoShiftPrompt = ({
  location,
  onStart,
  onChangeLocation,
  loading
}: {
  location: ScannerLocation;
  onStart: () => void;
  onChangeLocation: () => void;
  loading?: boolean;
}) => {
  const { session } = useAuth();
  const roleAllowed = canStartShift(session?.user.role ?? "");

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-gray-200 bg-white px-6 py-12 text-center dark:border-gray-700 dark:bg-[#1A1A2E]/80"
    >
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#FF8F66]/70">No Active Shift</p>
        <h3 className="mt-3 text-2xl font-semibold text-gray-900 dark:text-white">{location}</h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-white/50">Start the day&apos;s shift for this location to enable QR scanning and manual billing lookup.</p>
      </div>

      {!roleAllowed ? (
        <p className="text-sm text-red-600 dark:text-red-300">Only Owner, Admin, or Track Marshall can start the shift.</p>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        {roleAllowed ? (
          <button type="button" onClick={onStart} disabled={loading} className="ui-btn ui-btn-primary min-w-36">
            {loading ? "Starting..." : "Start Shift"}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onChangeLocation}
          className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-white/65 dark:hover:border-white/20 dark:hover:text-white"
        >
          Change Location
        </button>
      </div>
    </motion.div>
  );
};
