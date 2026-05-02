import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { ModulePageLayout } from "../../../components/layout/ModulePageLayout";
import { useAuth } from "../../../features/auth/auth-context";
import { initializeFirestore } from "../../../lib/firebase";
import { Dashboard } from "./Dashboard";
import { HistoryView } from "./HistoryView";
import { ManualBillingInput } from "./components/ManualBillingInput";
import { LocationSelect } from "./components/LocationSelect";
import { NoShiftPrompt, ShiftBanner } from "./components/ShiftBanner";
import { ShiftStartVerification } from "./components/ShiftStartVerification";
import { ShiftProvider } from "./context/ShiftContext";
import { QRScannerView } from "./QRScannerView";
import { ScanDetails } from "./ScanDetails";
import { useScannerApi } from "./hooks/useScannerApi";
import { useShift } from "./hooks/useShift";
import { ScanSerialItem, ShiftVerificationPhotos } from "./types/scanner.types";

interface UserProfile {
  name: string;
  role: string;
}

type InitState = "checking" | "needs-setup" | "ready";
type ScanView = "dashboard" | "scanner" | "history";

const canStartShiftForRole = (role?: string): boolean => {
  const normalizedRole = String(role ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return ["owner", "admin", "track_marshall", "trackmarshall"].includes(normalizedRole);
};

const ProfileSetup = ({
  uid,
  onComplete
}: {
  uid: string;
  onComplete: (profile: UserProfile) => void;
}) => {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!name.trim()) {
      return;
    }

    setSaving(true);
    setError(null);

    const db = initializeFirestore();
    if (!db) {
      setError("Firestore not available. Please try again.");
      setSaving(false);
      return;
    }

    try {
      const profile: UserProfile = { name: name.trim(), role: "staff" };
      await setDoc(doc(db, "users", uid), { ...profile, createdAt: serverTimestamp() }, { merge: true });
      onComplete(profile);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to save profile.");
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex min-h-[50vh] flex-col items-center justify-center gap-6 px-2"
    >
      <div className="text-center">
        <h2 className="text-2xl font-bold text-text">Setup Staff Profile</h2>
        <p className="mt-1 text-sm text-muted">Add your display name before using the scanner.</p>
      </div>

      <div className="w-full max-w-sm space-y-3">
        <input
          type="text"
          placeholder="Your full name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="ui-field w-full"
        />

        {error ? (
          <p className="rounded-xl border border-critical/30 bg-critical/10 px-4 py-3 text-sm text-critical">{error}</p>
        ) : null}

        <button
          type="button"
          disabled={!name.trim() || saving}
          onClick={() => void handleSubmit()}
          className="ui-btn ui-btn-primary mt-2 w-full"
        >
          {saving ? "Saving..." : "Continue"}
        </button>
      </div>
    </motion.div>
  );
};

const ScannerApp = ({ staffName }: { staffName: string }) => {
  const { session } = useAuth();
  const { selectedLocation, selectLocation, clearLocation, shift, loading: shiftLoading, error: shiftError, needsVerification, hasJoinedShift, startShift } = useShift();
  const { phase, result, errorMsg, fetchBill, submitUpdate, reset } = useScannerApi();
  const [view, setView] = useState<ScanView>("dashboard");
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [showStartShiftVerification, setShowStartShiftVerification] = useState(false);
  const [startShiftError, setStartShiftError] = useState<string | null>(null);

  const scannerSubnav: Array<{ id: ScanView; label: string }> = [
    { id: "dashboard", label: "Dashboard" },
    { id: "scanner", label: "Scanner" },
    { id: "history", label: "History" }
  ];

  const shiftActive = Boolean(shift);
  const scannerUnlocked = shiftActive && hasJoinedShift;

  useEffect(() => {
    if (!selectedLocation) {
      setShowCameraScanner(false);
      setView("dashboard");
      reset();
    }
  }, [reset, selectedLocation]);

  // Auto-close the verification modal when another user starts the shift
  useEffect(() => {
    if (shift && showStartShiftVerification) {
      setShowStartShiftVerification(false);
      setStartShiftError(null);
    }
  }, [shift, showStartShiftVerification]);

  const handleScanSuccess = useCallback(
    (billingId: string) => {
      if (!scannerUnlocked || !shift || !selectedLocation) {
        return;
      }
      setShowCameraScanner(false);
      setView("scanner");
      void fetchBill(billingId, {
        scannedBy: staffName,
        location: selectedLocation,
        shiftStartedBy: shift.startedBy
      });
    },
    [fetchBill, scannerUnlocked, shift, selectedLocation, staffName]
  );

  const canStartShift = canStartShiftForRole(session?.user.role);

  const handleOpenStartShift = useCallback(() => {
    if (!canStartShift) {
      setStartShiftError("Only Owner, Admin, or Track Marshall can start the shift.");
      return;
    }

    if (needsVerification) {
      // First user of the day — show photo upload modal
      setStartShiftError(null);
      setShowStartShiftVerification(true);
      return;
    }

    // Photos already exist for today — join/restart directly without modal
    setStartShiftError(null);
    void startShift(null).then((res) => {
      if (!res.ok) setStartShiftError(res.error);
    });
  }, [canStartShift, needsVerification, startShift]);

  const handleJoinShift = useCallback(() => {
    setStartShiftError(null);
    void startShift(null).then((res) => {
      if (!res.ok) setStartShiftError(res.error);
    });
  }, [startShift]);

  const joinOrStartPrompt = shiftActive && selectedLocation ? (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-6 py-12 text-center dark:border-[#00C853]/20 dark:bg-[#00C853]/10"
    >
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-emerald-600 dark:text-[#7CFFB2]">Shift Active</p>
        <h3 className="mt-3 text-2xl font-semibold text-gray-900 dark:text-white">{selectedLocation}</h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-white/50">
          Join this shift to start scanning and validating bookings.
        </p>
      </div>
      {canStartShift ? (
        <button type="button" onClick={handleJoinShift} disabled={shiftLoading} className="ui-btn ui-btn-primary min-w-36">
          {shiftLoading ? "Joining..." : "Join Shift"}
        </button>
      ) : (
        <p className="text-sm text-red-600 dark:text-red-300">Only Owner, Admin, or Track Marshall can join the shift.</p>
      )}
    </motion.div>
  ) : selectedLocation ? (
    <NoShiftPrompt location={selectedLocation} onStart={handleOpenStartShift} onChangeLocation={clearLocation} loading={shiftLoading} />
  ) : null;

  const handleStartShift = useCallback(async (photos: ShiftVerificationPhotos) => {
    const response = await startShift(photos);
    if (!response.ok) {
      setStartShiftError(response.error);
      return response;
    }
    setStartShiftError(null);
    setShowStartShiftVerification(false);
    return response;
  }, [startShift]);

  const handleSubmit = useCallback(
    (selected: ScanSerialItem[]) => {
      if (!shift || !selectedLocation) {
        return;
      }

      void submitUpdate(selected, {
        scannedBy: staffName,
        location: selectedLocation,
        shiftStartedBy: shift.startedBy
      });
    },
    [selectedLocation, shift, staffName, submitUpdate]
  );

  if (!selectedLocation) {
    return <LocationSelect selectedLocation={selectedLocation} onSelect={selectLocation} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {shift ? <ShiftBanner shift={shift} onChangeLocation={clearLocation} /> : null}

      {!shift ? (
        <div className="rounded-2xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-[#1A1A2E]/80">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-gray-500 dark:text-white/40">Selected Location</p>
              <p className="mt-1 text-lg font-semibold text-gray-900 dark:text-white">{selectedLocation}</p>
            </div>
            <button
              type="button"
              onClick={clearLocation}
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-900 dark:border-gray-700 dark:text-white/65 dark:hover:border-white/20 dark:hover:text-white"
            >
              Change Location
            </button>
          </div>
        </div>
      ) : null}

      {shiftError ? (
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">{shiftError}</div>
      ) : null}

      {startShiftError ? (
        <div className="rounded-xl border border-critical/30 bg-critical/10 px-4 py-3 text-sm text-critical">{startShiftError}</div>
      ) : null}

      <div className="flex gap-1 rounded-xl border border-border bg-base p-1">
        {scannerSubnav.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setView(id);
              if (id === "scanner" && phase !== "result") {
                reset();
              }
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-all ${
              view === id ? "bg-accent/15 text-accent shadow" : "text-muted hover:text-text"
            }`}
          >
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="min-h-[40vh]">
        <AnimatePresence mode="wait">
          {view === "dashboard" ? (
            <motion.div key="dashboard" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}>
              {scannerUnlocked ? (
                <Dashboard
                  location={selectedLocation}
                  shiftActive
                  onScanNow={() => { setView("scanner"); reset(); }}
                  onViewHistory={() => { setShowCameraScanner(false); setView("history"); }}
                />
              ) : (
                joinOrStartPrompt
              )}
            </motion.div>
          ) : null}

          {view === "scanner" ? (
            <motion.div
              key="scanner"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 10 }}
              className="flex flex-col gap-4"
            >
              {!scannerUnlocked ? (
                joinOrStartPrompt
              ) : (phase === "result" || phase === "updating" || phase === "done") && result ? (
                <ScanDetails
                  result={result}
                  isUpdating={phase === "updating"}
                  isSuccess={phase === "done"}
                  onSubmit={handleSubmit}
                  onReset={reset}
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <motion.button
                      type="button"
                      disabled={phase === "loading"}
                      onClick={() => setShowCameraScanner(true)}
                      whileTap={{ scale: 0.97 }}
                      className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-panel p-6 text-center transition-all hover:border-accent/40 hover:bg-panel/80 disabled:opacity-50"
                    >
                      <div>
                        <p className="font-semibold text-text">Scan QR Code</p>
                        <p className="mt-0.5 text-xs text-muted">Use device camera</p>
                      </div>
                    </motion.button>

                    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-panel/50 p-6 text-center">
                      <p className="text-xs text-muted">Or enter manually below</p>
                    </div>
                  </div>

                  <ManualBillingInput
                    onSubmit={(billingId) => {
                      if (!shift || !selectedLocation) return;
                      void fetchBill(billingId, {
                        scannedBy: staffName,
                        location: selectedLocation,
                        shiftStartedBy: shift.startedBy
                      });
                    }}
                    loading={phase === "loading"}
                  />

                  {phase === "loading" ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-panel/50 py-4 text-sm text-muted">
                      <svg className="size-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Looking up billing ID...
                    </div>
                  ) : null}

                  {phase === "error" && errorMsg ? (
                    <div className="rounded-xl border border-critical/30 bg-critical/10 px-4 py-3 text-sm text-critical">{errorMsg}</div>
                  ) : null}
                </>
              )}
            </motion.div>
          ) : null}

          {view === "history" ? (
            <motion.div key="history" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}>
              {scannerUnlocked ? <HistoryView /> : joinOrStartPrompt}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {showCameraScanner && scannerUnlocked ? <QRScannerView onScanSuccess={handleScanSuccess} onClose={() => setShowCameraScanner(false)} /> : null}
      </AnimatePresence>

      <AnimatePresence>
        {showStartShiftVerification && selectedLocation && session?.user.id ? (
          <ShiftStartVerification
            location={selectedLocation}
            userId={session.user.id}
            canStartShift={canStartShift}
            permissionMessage={canStartShift ? null : "Only Owner, Admin, or Track Marshall can start the shift."}
            onStartShift={handleStartShift}
            onCancel={() => setShowStartShiftVerification(false)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
};

const ScannerModuleInner = ({ embedded = false }: { embedded?: boolean }) => {
  const { session } = useAuth();
  const [initState, setInitState] = useState<InitState>("checking");
  const [staffProfile, setStaffProfile] = useState<UserProfile | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.user?.id) {
      return;
    }

    let cancelled = false;
    const uid = session.user.id;
    const db = initializeFirestore();

    if (!db) {
      setStaffProfile({ name: session.user.name, role: "staff" });
      setInitState("ready");
      return;
    }

    void getDoc(doc(db, "users", uid))
      .then((snapshot) => {
        if (cancelled) {
          return;
        }

        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<UserProfile>;
          setStaffProfile({
            name: data.name?.trim() || session.user.name,
            role: data.role?.trim() || "staff"
          });
          setInitState("ready");
          return;
        }

        setInitState("needs-setup");
      })
      .catch((reason: Error) => {
        if (cancelled) {
          return;
        }

        setCheckError(reason.message);
        setStaffProfile({ name: session.user.name, role: "staff" });
        setInitState("ready");
      });

    return () => {
      cancelled = true;
    };
  }, [session?.user.id, session?.user.name]);

  if (!session) {
    return null;
  }

  const subtitle = staffProfile ? `Staff: ${staffProfile.name}` : "QR-based booking validation";

  const content = (
    <AnimatePresence mode="wait">
      {initState === "checking" ? (
        <motion.div
          key="checking"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="flex flex-col items-center justify-center gap-4 py-24"
        >
          <svg className="size-8 animate-spin text-accent" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <p className="text-sm text-muted">Loading staff profile...</p>
        </motion.div>
      ) : null}

      {initState === "needs-setup" ? (
        <motion.div key="setup" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <ProfileSetup
            uid={session.user.id}
            onComplete={(profile) => {
              setStaffProfile(profile);
              setInitState("ready");
            }}
          />
        </motion.div>
      ) : null}

      {initState === "ready" && staffProfile ? (
        <motion.div key="app" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          {checkError ? (
            <div className="mb-4 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs text-warning">
              Firestore unavailable: {checkError}. Working in offline mode.
            </div>
          ) : null}
          <ScannerApp staffName={staffProfile.name} />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  if (embedded) {
    return content;
  }

  return (
    <ModulePageLayout
      moduleTab="Track"
      title="Go-Kart Scanner"
      subtitle={subtitle}
      breadcrumbs={["Pipeline", "Track", "Scanner"]}
    >
      {content}
    </ModulePageLayout>
  );
};

const ScannerModule = ({ embedded = false }: { embedded?: boolean }) => (
  <ShiftProvider>
    <ScannerModuleInner embedded={embedded} />
  </ShiftProvider>
);

export default ScannerModule;
