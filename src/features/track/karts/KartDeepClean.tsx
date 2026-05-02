import { ChangeEvent, useEffect, useState } from "react";
import { DeepCleanAssignment, KartDeepCleanLogRecord } from "../services/kartService";
import { ScannerLocation } from "../scanner/types/scanner.types";

type SelectedPhoto = {
  file: File;
  previewUrl: string;
};

export const KartDeepClean = ({
  open,
  location,
  assignment,
  assignmentLoading,
  canUpload,
  loading,
  historyRows,
  onClose,
  onSubmit
}: {
  open: boolean;
  location: ScannerLocation;
  assignment: DeepCleanAssignment | null;
  assignmentLoading: boolean;
  canUpload: boolean;
  loading?: boolean;
  historyRows: KartDeepCleanLogRecord[];
  onClose: () => void;
  onSubmit: (photos: File[]) => Promise<void>;
}) => {
  const [activeTab, setActiveTab] = useState<"new" | "history">("new");
  const [selectedPhotos, setSelectedPhotos] = useState<SelectedPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab("new");
    setSelectedPhotos([]);
    setError(null);
  }, [open]);

  useEffect(() => {
    return () => {
      selectedPhotos.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
    };
  }, [selectedPhotos]);

  if (!open) return null;

  const alreadyCleaned = assignment?.cleaned === true;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextFiles = Array.from(event.target.files ?? []).slice(0, 2);
    if (nextFiles.length === 0) return;

    setSelectedPhotos((current) => {
      current.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
      return nextFiles.map((file) => ({
        file,
        previewUrl: URL.createObjectURL(file)
      }));
    });
    setError(null);
  };

  const handleSubmit = async () => {
    if (!canUpload) {
      setError("Only Owner, Admin, or Track Marshall can perform deep clean uploads.");
      return;
    }
    if (alreadyCleaned) {
      setError("Today's deep clean already completed.");
      return;
    }
    if (!assignment) {
      setError("No kart assigned for deep clean today.");
      return;
    }
    if (selectedPhotos.length < 1 || selectedPhotos.length > 2) {
      setError("Upload minimum 1 and maximum 2 images.");
      return;
    }
    await onSubmit(selectedPhotos.map((item) => item.file));
  };

  const formatDate = (value: KartDeepCleanLogRecord["cleanedAt"]): string => {
    if (!value || typeof value.toDate !== "function") return "-";
    return value.toDate().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  };

  return (
    <div className="fixed inset-0 z-50 flex min-h-screen items-center justify-center overflow-y-auto bg-gray-900/40 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-3xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-[#0F0F1A]">
        {/* Fixed header */}
        <div className="shrink-0 p-5 pb-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#FF8F66]/80">Daily Deep Clean</p>
              <h3 className="mt-2 text-2xl font-semibold text-gray-900 dark:text-white">{location}</h3>
              <p className="mt-2 text-sm text-gray-600 dark:text-white/60">
                A kart is auto-assigned each day based on least-recent deep clean.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-full border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:border-gray-300 hover:text-gray-900 disabled:opacity-50 dark:border-gray-700 dark:text-white/60 dark:hover:text-white"
            >
              Close
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="space-y-4">
          <div className="inline-flex rounded-xl border border-gray-200 bg-gray-100 p-1 dark:border-gray-700 dark:bg-[#11162A]">
            <button
              type="button"
              onClick={() => setActiveTab("new")}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "new"
                  ? "bg-white text-gray-900 shadow-sm dark:bg-[#1A1A2E] dark:text-white"
                  : "text-gray-600 dark:text-white/60"
              }`}
            >
              Today&apos;s Clean
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "history"
                  ? "bg-white text-gray-900 shadow-sm dark:bg-[#1A1A2E] dark:text-white"
                  : "text-gray-600 dark:text-white/60"
              }`}
            >
              History
            </button>
          </div>

          {activeTab === "new" ? (
            <div className="space-y-4">
              {!canUpload ? (
                <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
                  Only Owner, Admin, or Track Marshall can perform deep clean uploads.
                </div>
              ) : null}

              {/* Assignment loading */}
              {assignmentLoading ? (
                <div className="flex h-32 items-center justify-center text-sm text-gray-500 dark:text-white/50">
                  Assigning kart for today&apos;s deep clean...
                </div>
              ) : !assignment ? (
                <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
                  No eligible karts available for deep cleaning. All karts may be under repair, damaged, or have engine failure.
                </div>
              ) : alreadyCleaned ? (
                /* Already cleaned — show completion summary */
                <div className="rounded-xl border border-success/30 bg-success/10 p-5">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-full bg-success/20 text-lg">
                      ✅
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-success">Today&apos;s deep clean already completed</p>
                      <p className="mt-0.5 text-xs text-success/70">
                        Kart <span className="font-bold">{assignment.kartNumber}</span> cleaned by{" "}
                        <span className="font-medium">{assignment.cleanedBy ?? "—"}</span>
                      </p>
                    </div>
                  </div>

                  {assignment.images && assignment.images.length > 0 ? (
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {assignment.images.map((url, i) => (
                        <img
                          key={url}
                          src={url}
                          alt={`Deep clean ${i + 1}`}
                          className="h-40 w-full rounded-lg object-cover"
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                /* Assignment exists, not yet cleaned — show kart card + upload */
                <>
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-[#1A1A2E]">
                    <p className="text-xs font-medium uppercase tracking-widest text-gray-500 dark:text-white/45">
                      Assigned Kart
                    </p>
                    <div className="mt-2 flex items-center gap-3">
                      <span className="text-2xl font-bold text-[#FF6B35]">{assignment.kartNumber}</span>
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-500">
                        Auto-assigned
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-gray-400 dark:text-white/35">
                      Selected based on least-recent deep clean date. One clean per location per day.
                    </p>
                  </div>

                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-[#1A1A2E]">
                    <p className="text-sm font-medium text-gray-900 dark:text-white">Upload Images (1 to 2)</p>
                    <p className="mt-1 text-xs text-gray-500 dark:text-white/45">
                      Use camera/file input. Maximum two images.
                    </p>

                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      multiple
                      onChange={handleFileChange}
                      disabled={!canUpload || loading}
                      className="mt-3 w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-[#FF6B35] file:px-3 file:py-2 file:text-sm file:font-medium file:text-white disabled:opacity-50 dark:text-white/70"
                    />

                    {selectedPhotos.length > 0 ? (
                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {selectedPhotos.map((photo, index) => (
                          <img
                            key={`${photo.previewUrl}-${index}`}
                            src={photo.previewUrl}
                            alt={`Deep clean preview ${index + 1}`}
                            className="h-40 w-full rounded-lg object-cover"
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="mt-4 flex h-40 w-full items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-100 dark:border-gray-700 dark:bg-black/40">
                        <span className="text-xs text-gray-500 dark:text-white/35">No images selected</span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-[#0F0F1A]">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-700">
                  <thead className="bg-gray-50 dark:bg-[#11162A]">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.09em] text-gray-500 dark:text-white/55">
                        Kart Number
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.09em] text-gray-500 dark:text-white/55">
                        Employee Name
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.09em] text-gray-500 dark:text-white/55">
                        Date & Time
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.09em] text-gray-500 dark:text-white/55">
                        Uploaded Images
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {historyRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-sm text-gray-500 dark:text-white/50">
                          No deep clean uploads for this location.
                        </td>
                      </tr>
                    ) : (
                      historyRows.map((row) => {
                        const images = row.photoUrls && row.photoUrls.length > 0 ? row.photoUrls : [row.photoUrl];
                        return (
                          <tr key={row.id}>
                            <td className="px-4 py-3 text-gray-900 dark:text-white">{row.kartNumber}</td>
                            <td className="px-4 py-3 text-gray-700 dark:text-white/70">{row.cleanedBy}</td>
                            <td className="px-4 py-3 text-gray-700 dark:text-white/70">{formatDate(row.cleanedAt)}</td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-2">
                                {images.map((url) => (
                                  <img
                                    key={url}
                                    src={url}
                                    alt={`${row.kartNumber} deep clean`}
                                    className="h-16 w-20 rounded-lg object-cover"
                                  />
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {error ? (
            <div className="rounded-xl border border-critical/30 bg-critical/10 px-4 py-3 text-sm text-critical">
              {error}
            </div>
          ) : null}
          </div>
        </div>

        {/* Fixed footer */}
        <div className="shrink-0 border-t border-gray-200 p-5 dark:border-gray-700">
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm font-medium text-gray-600 hover:border-gray-300 hover:text-gray-900 disabled:opacity-50 dark:border-gray-700 dark:text-white/60 dark:hover:text-white sm:w-auto"
            >
              Cancel
            </button>
            {activeTab === "new" && assignment && !alreadyCleaned ? (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!canUpload || loading || selectedPhotos.length < 1 || selectedPhotos.length > 2}
                className="w-full rounded-xl bg-[#FF6B35] px-4 py-3 text-sm font-medium text-white transition hover:bg-[#FF8F66] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {loading ? "Saving..." : "Save Deep Clean"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
