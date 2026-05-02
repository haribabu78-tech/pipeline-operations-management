import { useEffect, useMemo, useState } from "react";
import { SummaryCards } from "../../../components/ui/SummaryCards";
import { ensureFirebaseAuthForStorage } from "../../../lib/firebase-auth";
import { useAuth } from "../../auth/auth-context";
import { KartDeepClean } from "./KartDeepClean";
import { KartForm } from "./KartForm";
import { KartList } from "./KartList";
import {
  DeepCleanAssignment,
  deleteKart,
  getOrCreateDailyAssignment,
  isKartManagerRole,
  KartDeepCleanLogRecord,
  KartRecord,
  loadSelectedKartLocation,
  performKartDeepClean,
  persistSelectedKartLocation,
  saveKart,
  subscribeDailyAssignment,
  subscribeDeepCleanHistoryByLocation,
  subscribeDailyDeepCleanByLocation,
  subscribeKartsByLocation
} from "../services/kartService";
import { SCANNER_LOCATIONS, ScannerLocation } from "../scanner/types/scanner.types";

export const KartsDashboard = () => {
  const { session } = useAuth();
  const defaultLocation = loadSelectedKartLocation() || SCANNER_LOCATIONS[0];
  const [selectedLocation, setSelectedLocation] = useState<ScannerLocation>(defaultLocation);
  const [karts, setKarts] = useState<KartRecord[]>([]);
  const [todayDeepClean, setTodayDeepClean] = useState<KartDeepCleanLogRecord | null>(null);
  const [assignment, setAssignment] = useState<DeepCleanAssignment | null>(null);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deepCleaning, setDeepCleaning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deepCleanOpen, setDeepCleanOpen] = useState(false);
  const [editingKart, setEditingKart] = useState<KartRecord | null>(null);
  const [deepCleanHistoryRows, setDeepCleanHistoryRows] = useState<KartDeepCleanLogRecord[]>([]);

  const role = session?.user.role ?? "";
  const canManage = isKartManagerRole(role);

  useEffect(() => {
    persistSelectedKartLocation(selectedLocation);
  }, [selectedLocation]);

  useEffect(() => {
    let disposed = false;
    let unsubscribeKarts: (() => void) | null = null;
    let unsubscribeDeepClean: (() => void) | null = null;
    let unsubscribeDeepCleanHistory: (() => void) | null = null;
    let unsubscribeAssignment: (() => void) | null = null;

    const setup = async () => {
      setLoading(true);
      setError(null);

      try {
        await ensureFirebaseAuthForStorage();
        if (disposed) return;
      } catch (reason) {
        if (!disposed) {
          setError(reason instanceof Error ? reason.message : "Firebase authentication failed.");
          setLoading(false);
        }
        return;
      }

      unsubscribeKarts = subscribeKartsByLocation(
        selectedLocation,
        (records) => {
          if (disposed) return;
          setKarts(records);
          setLoading(false);
        },
        (reason) => {
          if (disposed) return;
          setError(reason.message);
          setLoading(false);
        }
      );

      unsubscribeDeepClean = subscribeDailyDeepCleanByLocation(
        selectedLocation,
        (record) => {
          if (!disposed) setTodayDeepClean(record);
        },
        (reason) => {
          if (!disposed) setError(reason.message);
        }
      );

      unsubscribeDeepCleanHistory = subscribeDeepCleanHistoryByLocation(
        selectedLocation,
        (records) => {
          if (!disposed) setDeepCleanHistoryRows(records);
        },
        (reason) => {
          if (!disposed) setError(reason.message);
        }
      );

      unsubscribeAssignment = subscribeDailyAssignment(
        selectedLocation,
        (data) => {
          if (!disposed) setAssignment(data);
        },
        (reason) => {
          if (!disposed) setError(reason.message);
        }
      );
    };

    void setup();

    return () => {
      disposed = true;
      unsubscribeKarts?.();
      unsubscribeDeepClean?.();
      unsubscribeDeepCleanHistory?.();
      unsubscribeAssignment?.();
    };
  }, [selectedLocation]);

  const stats = useMemo(
    () => [
      { id: "total", label: "Total Karts", value: String(karts.length), tone: "info" as const },
      { id: "good", label: "Good Condition", value: String(karts.filter((item) => item.condition === "good").length), tone: "success" as const },
      {
        id: "repair",
        label: "Under Repair",
        value: String(karts.filter((item) => item.status === "under_repair").length),
        tone: "warning" as const
      },
      {
        id: "engine",
        label: "Engine Fail",
        value: String(karts.filter((item) => item.engineStatus === "engine_fail").length),
        tone: "critical" as const
      }
    ],
    [karts]
  );

  const openCreate = () => {
    setEditingKart(null);
    setFormOpen(true);
  };

  const openEdit = (kart: KartRecord) => {
    setEditingKart(kart);
    setFormOpen(true);
  };

  const handleOpenDeepClean = async () => {
    setDeepCleanOpen(true);

    // If no assignment yet, auto-create one
    if (!assignment) {
      setAssignmentLoading(true);
      try {
        await getOrCreateDailyAssignment(selectedLocation, karts);
        // The real-time subscription will pick up the new doc
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to assign kart for deep clean.");
      } finally {
        setAssignmentLoading(false);
      }
    }
  };

  const handleSaveKart = async (values: {
    kartNumber: string;
    location: ScannerLocation;
    condition: "good" | "damaged";
    engineStatus: "working" | "engine_fail";
    status: "available" | "under_repair";
  }) => {
    if (!session) return;
    if (!canManage) {
      setError("Only Owner, Admin, or Track Marshall can manage karts.");
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      await saveKart({
        id: editingKart?.id,
        kartNumber: values.kartNumber,
        location: values.location,
        condition: values.condition,
        engineStatus: values.engineStatus,
        status: values.status,
        userId: session.user.id
      });
      setSuccess(editingKart ? "Kart updated successfully." : "Kart added successfully.");
      setFormOpen(false);
      setEditingKart(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to save kart.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeepClean = async (photos: File[]) => {
    if (!session || !assignment) return;
    if (!canManage) {
      setError("Only Owner, Admin, or Track Marshall can perform deep clean.");
      return;
    }

    const kart = karts.find((k) => k.id === assignment.kartId);
    if (!kart) {
      setError("Assigned kart not found in the current location.");
      return;
    }

    setDeepCleaning(true);
    setError(null);
    setSuccess(null);

    try {
      await performKartDeepClean({
        kart,
        location: selectedLocation,
        cleanedBy: session.user.name || "Track Staff",
        cleanedByUid: session.user.id,
        photos
      });
      setSuccess(`Deep clean completed for ${kart.kartNumber}.`);
      setDeepCleanOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to save deep clean.");
    } finally {
      setDeepCleaning(false);
    }
  };

  const handleDeleteKart = async (kart: KartRecord) => {
    if (!canManage) {
      setError("Only Owner, Admin, or Track Marshall can delete karts.");
      return;
    }

    setDeleting(true);
    setError(null);
    setSuccess(null);
    try {
      await deleteKart(kart.location, kart.id);
      setSuccess(`Deleted ${kart.kartNumber}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to delete kart.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-[#1A1A2E]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#FF8F66]/80">Location Based Kart Ops</p>
            <h2 className="text-2xl font-semibold text-gray-900 dark:text-white">Karts</h2>
            <p className="text-sm text-gray-600 dark:text-white/60">
              Manage kart readiness, repairs, and the daily deep clean for the selected location.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="flex flex-col gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.18em] text-gray-500 dark:text-white/45">Location</span>
              <select
                value={selectedLocation}
                onChange={(event) => setSelectedLocation(event.target.value as ScannerLocation)}
                className="min-w-56 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-[#FF6B35] dark:border-gray-700 dark:bg-[#0F0F1A] dark:text-white"
              >
                {SCANNER_LOCATIONS.map((location) => (
                  <option key={location} value={location}>
                    {location}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => void handleOpenDeepClean()}
              className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-medium text-gray-700 transition hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-white/70 dark:hover:border-white/20 dark:hover:text-white"
            >
              Deep Clean
            </button>

            {canManage ? (
              <button
                type="button"
                onClick={openCreate}
                className="rounded-xl bg-[#FF6B35] px-4 py-3 text-sm font-medium text-white transition hover:bg-[#FF8F66]"
              >
                Add Kart
              </button>
            ) : null}
          </div>
        </div>

        {!canManage ? (
          <p className="mt-4 text-sm text-amber-600 dark:text-amber-300">
            View-only access. Only Owner, Admin, or Track Marshall can add, update, or deep clean karts.
          </p>
        ) : null}
      </div>

      {error ? <div className="rounded-xl border border-critical/30 bg-critical/10 px-4 py-3 text-sm text-critical">{error}</div> : null}
      {success ? <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">{success}</div> : null}

      {todayDeepClean ? (
        <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">
          Today&apos;s deep clean completed by {todayDeepClean.cleanedBy} for {todayDeepClean.kartNumber}.
        </div>
      ) : null}

      <SummaryCards items={stats} />

      <KartList
        karts={karts}
        canManage={canManage}
        loading={loading}
        onEdit={openEdit}
        onDelete={handleDeleteKart}
        deleting={deleting}
      />

      <KartForm
        open={formOpen}
        initialKart={editingKart}
        selectedLocation={selectedLocation}
        submitting={saving}
        onClose={() => {
          setFormOpen(false);
          setEditingKart(null);
        }}
        onSubmit={handleSaveKart}
      />

      <KartDeepClean
        open={deepCleanOpen}
        location={selectedLocation}
        assignment={assignment}
        assignmentLoading={assignmentLoading}
        canUpload={canManage}
        loading={deepCleaning}
        historyRows={deepCleanHistoryRows}
        onClose={() => {
          setDeepCleanOpen(false);
        }}
        onSubmit={handleDeepClean}
      />
    </div>
  );
};
