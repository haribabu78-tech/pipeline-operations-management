import { ChangeEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { activitiesApi, ActivitiesHierarchyResponse } from "../../api/activities";
import {
  createGameDocumentId,
  createSubGameDocumentId,
  createVariantDocumentId
} from "../../api/activities-firestore";
import { ActivityGameTreeRecord, ActivityLocationTreeRecord, BranchLocationKey, VendorRegistrationRecord } from "../../api/types";
import { vendorRegistrationApi } from "../../api/vendor-registration";
import { ModulePageLayout } from "../../components/layout/ModulePageLayout";
import { AsyncContent } from "../../components/ui/AsyncContent";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { DetailPanel } from "../../components/ui/DetailPanel";
import { EmptyState } from "../../components/ui/EmptyState";
import { FeedbackBanner, FeedbackBannerStack } from "../../components/ui/FeedbackBanner";
import { FilterBar, FilterField } from "../../components/ui/FilterBar";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { SummaryCards, SummaryCardItem } from "../../components/ui/SummaryCards";
import { useAuth } from "../../features/auth/auth-context";
import { uploadPipelineFile } from "../../lib/firebase-storage";

const LOCATION_OPTIONS: Array<{ id: BranchLocationKey; name: string }> = [
  { id: "0", name: "Visakhapatnam" },
  { id: "1", name: "Kakinada" },
  { id: "2", name: "Rajahmundry" }
];

type ActivitiesView = "list" | "combos";
type VariantMetric = "duration" | "laps";
type SubGameDialogMode = "variants" | "edit_subgame" | "edit_variant";

interface VariantDraft {
  key: string;
  label: string;
  price: string;
  metricType: VariantMetric;
  metricValue: string;
  active: boolean;
  notes: string;
}

interface SubGameDraft {
  key: string;
  name: string;
  notes: string;
  variants: VariantDraft[];
}

type GameType = "our_game" | "vendor_game";

interface GameDraft {
  key: string;
  name: string;
  status: "Active" | "Inactive";
  imageUrl: string;
  imageFile: File | null;
  imagePreview: string;
  shortDescription: string;
  longDescription: string;
  gameType: GameType;
  vendorUserId: string;
  vendorName: string;
  vendorBranchId: string;
  subGames: SubGameDraft[];
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}

const createDraftKey = (): string => `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const createVariantDraft = (): VariantDraft => ({
  key: createDraftKey(),
  label: "",
  price: "",
  metricType: "duration",
  metricValue: "",
  active: true,
  notes: ""
});

const createSubGameDraft = (): SubGameDraft => ({
  key: createDraftKey(),
  name: "",
  notes: "",
  variants: [createVariantDraft()]
});

const createGameDraft = (): GameDraft => ({
  key: createDraftKey(),
  name: "",
  status: "Active",
  imageUrl: "",
  imageFile: null,
  imagePreview: "",
  shortDescription: "",
  longDescription: "",
  gameType: "our_game",
  vendorUserId: "",
  vendorName: "",
  vendorBranchId: "",
  subGames: [createSubGameDraft()]
});

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });

const toDrafts = (location?: ActivityLocationTreeRecord): GameDraft[] =>
  (location?.games ?? []).map((game) => ({
    key: game.id,
    name: game.name,
    status: game.status,
    imageUrl: game.imageUrl ?? "",
    imageFile: null,
    imagePreview: game.imageUrl ?? "",
    shortDescription: String(game.metadata?.shortDescription ?? ""),
    longDescription: String(game.metadata?.longDescription ?? ""),
    gameType: (game.metadata?.gameType as GameType) ?? "our_game",
    vendorUserId: String(game.metadata?.vendorUserId ?? ""),
    vendorName: String(game.metadata?.vendorName ?? ""),
    vendorBranchId: String(game.metadata?.vendorBranchId ?? ""),
    subGames: game.subGames.map((subGame) => ({
      key: subGame.id,
      name: subGame.name,
      notes: String(subGame.metadata?.notes ?? ""),
      variants: subGame.variants.map((variant) => ({
        key: variant.id,
        label: variant.label,
        price: String(variant.price),
        metricType: typeof variant.laps === "number" && variant.laps > 0 ? "laps" : "duration",
        metricValue: String(variant.laps ?? variant.durationMinutes ?? ""),
        active: variant.active,
        notes: String(variant.metadata?.notes ?? "")
      }))
    }))
  }));

const getLocationName = (locationId: BranchLocationKey, hierarchy?: ActivityLocationTreeRecord[]): string =>
  hierarchy?.find((entry) => entry.id === locationId)?.name ??
  LOCATION_OPTIONS.find((entry) => entry.id === locationId)?.name ??
  locationId;

const formatMetric = (variant: { metricType: VariantMetric; metricValue: string }): string => {
  const value = String(variant.metricValue ?? "").trim();
  if (!value) {
    return "Metric pending";
  }
  return variant.metricType === "laps" ? `${value} laps` : `${value} min`;
};

const formatSavedMetric = (variant: { durationMinutes?: number; laps?: number }): string => {
  if (typeof variant.laps === "number" && variant.laps > 0) {
    return `${variant.laps} laps`;
  }
  if (typeof variant.durationMinutes === "number" && variant.durationMinutes > 0) {
    return `${variant.durationMinutes} min`;
  }
  return "Metric pending";
};

// ---------------------------------------------------------------------------
// Internal modal wrapper — provides Escape-to-close, click-outside, ARIA, and
// consistent styling for every dialog in this module.
// ---------------------------------------------------------------------------
const ModalShell = ({
  open,
  onClose,
  maxWidth = "max-w-lg",
  children
}: {
  open: boolean;
  onClose: () => void;
  maxWidth?: string;
  children: ReactNode;
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    dialogRef.current?.focus();
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={`w-full ${maxWidth} rounded-xl border border-border/70 bg-panel shadow-2xl focus:outline-none`}
      >
        {children}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
const ActivitiesModule = ({ view }: { view: ActivitiesView }) => {
  const { session } = useAuth();
  const token = session?.token;
  const canManageActivities = session?.user.role === "Owner" || session?.user.role === "Admin";

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [hierarchy, setHierarchy] = useState<ActivityLocationTreeRecord[]>([]);
  const [activeLocation, setActiveLocation] = useState<BranchLocationKey>("0");
  const [draftsByLocation, setDraftsByLocation] = useState<Record<string, GameDraft[]>>({});
  const [selectedGameKey, setSelectedGameKey] = useState<string | null>(null);
  const [showAddGameModal, setShowAddGameModal] = useState(false);
  const [newGameName, setNewGameName] = useState("");
  const [newGameImageFile, setNewGameImageFile] = useState<File | null>(null);
  const [newGameImagePreview, setNewGameImagePreview] = useState("");
  const [showAddSubGameModal, setShowAddSubGameModal] = useState(false);
  const [newSubGameName, setNewSubGameName] = useState("");
  const [subGameMenuKey, setSubGameMenuKey] = useState<string | null>(null);
  const [activeSubGameKey, setActiveSubGameKey] = useState<string | null>(null);
  const [activeVariantKey, setActiveVariantKey] = useState<string | null>(null);
  const [subGameDialogMode, setSubGameDialogMode] = useState<SubGameDialogMode>("variants");
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [newGameType, setNewGameType] = useState<GameType>("our_game");
  const [newGameVendorUserId, setNewGameVendorUserId] = useState("");
  const [newGameVendorName, setNewGameVendorName] = useState("");
  const [newGameVendorBranchId, setNewGameVendorBranchId] = useState("");
  const [approvedVendors, setApprovedVendors] = useState<VendorRegistrationRecord[]>([]);

  const isThirdParty = session?.user.role === "ThirdParty";

  const loadHierarchy = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const result: ActivitiesHierarchyResponse = await activitiesApi.listHierarchy(token);
      setHierarchy(result.locations);
      setDraftsByLocation(() => {
        const next: Record<string, GameDraft[]> = {};
        const keys = new Set<string>([...LOCATION_OPTIONS.map((entry) => entry.id), ...result.locations.map((entry) => entry.id)]);
        keys.forEach((locationId) => {
          next[locationId] = toDrafts(result.locations.find((entry) => entry.id === locationId));
        });
        return next;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to load activities.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHierarchy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!token || !canManageActivities) return;
    void vendorRegistrationApi.listApproved(token).then(setApprovedVendors).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, canManageActivities]);

  const availableLocations = useMemo(() => {
    const base = new Map<string, { id: BranchLocationKey; name: string }>();
    LOCATION_OPTIONS.forEach((entry) => base.set(entry.id, entry));
    hierarchy.forEach((entry) => base.set(entry.id, { id: entry.id, name: entry.name }));
    return [...base.values()].sort((left, right) => left.id.localeCompare(right.id));
  }, [hierarchy]);

  useEffect(() => {
    if (!availableLocations.some((entry) => entry.id === activeLocation) && availableLocations[0]) {
      setActiveLocation(availableLocations[0].id);
    }
  }, [activeLocation, availableLocations]);

  const allCurrentDrafts = draftsByLocation[activeLocation] ?? [];
  const currentDrafts = isThirdParty
    ? allCurrentDrafts.filter((game) => game.gameType === "vendor_game" && game.vendorUserId === session?.user.id)
    : allCurrentDrafts;
  const currentLocationName = getLocationName(activeLocation, hierarchy);
  const selectedGame = currentDrafts.find((game) => game.key === selectedGameKey) ?? null;
  const activeSubGame = selectedGame?.subGames.find((subGame) => subGame.key === activeSubGameKey) ?? null;
  const activeVariant = activeSubGame?.variants.find((variant) => variant.key === activeVariantKey) ?? null;

  useEffect(() => {
    if (currentDrafts.length === 0) {
      setSelectedGameKey(null);
      return;
    }
    if (!selectedGameKey || !currentDrafts.some((game) => game.key === selectedGameKey)) {
      setSelectedGameKey(currentDrafts[0].key);
    }
  }, [currentDrafts, selectedGameKey]);

  useEffect(() => {
    setSubGameMenuKey(null);
    if (!selectedGame) {
      setActiveSubGameKey(null);
      setActiveVariantKey(null);
      return;
    }
    if (!activeSubGameKey || !selectedGame.subGames.some((subGame) => subGame.key === activeSubGameKey)) {
      setActiveSubGameKey(null);
      setActiveVariantKey(null);
    }
  }, [activeSubGameKey, selectedGame]);

  useEffect(() => {
    if (!activeSubGame) {
      setActiveVariantKey(null);
      return;
    }
    if (!activeVariantKey || !activeSubGame.variants.some((variant) => variant.key === activeVariantKey)) {
      setActiveVariantKey(activeSubGame.variants[0]?.key ?? null);
    }
  }, [activeSubGame, activeVariantKey]);

  // Close context menu on outside click
  useEffect(() => {
    if (!subGameMenuKey) return;
    const handler = () => setSubGameMenuKey(null);
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [subGameMenuKey]);

  const updateLocationDrafts = (updater: (current: GameDraft[]) => GameDraft[]) => {
    setDraftsByLocation((current) => ({ ...current, [activeLocation]: updater(current[activeLocation] ?? []) }));
  };

  const counts = useMemo(
    () => ({
      games: currentDrafts.length,
      subGames: currentDrafts.reduce((sum, game) => sum + game.subGames.length, 0),
      variants: currentDrafts.reduce((sum, game) => sum + game.subGames.reduce((sub, subGame) => sub + subGame.variants.length, 0), 0)
    }),
    [currentDrafts]
  );

  const summaryItems = useMemo<SummaryCardItem[]>(
    () => [
      { id: "location", label: "Active Location", value: currentLocationName, tone: "info" },
      { id: "games", label: "Games", value: String(counts.games), tone: "info" },
      { id: "subgames", label: "Sub Games", value: String(counts.subGames), tone: "muted" },
      { id: "variants", label: "Variants", value: String(counts.variants), tone: "success" }
    ],
    [counts, currentLocationName]
  );

  const addGame = (prefill?: Partial<Pick<GameDraft, "name" | "imageFile" | "imagePreview" | "imageUrl" | "gameType" | "vendorUserId" | "vendorName" | "vendorBranchId">>) => {
    const nextGame: GameDraft = { ...createGameDraft(), ...prefill };
    updateLocationDrafts((current) => [...current, nextGame]);
    setSelectedGameKey(nextGame.key);
  };

  const updateGame = (gameKey: string, updater: (game: GameDraft) => GameDraft) =>
    updateLocationDrafts((current) => current.map((game) => (game.key === gameKey ? updater(game) : game)));

  const removeGame = (gameKey: string) =>
    updateLocationDrafts((current) => current.filter((game) => game.key !== gameKey));

  const addSubGame = (gameKey: string, name: string = "") =>
    updateGame(gameKey, (game) => ({ ...game, subGames: [...game.subGames, { ...createSubGameDraft(), name }] }));

  const updateSubGame = (gameKey: string, subGameKey: string, updater: (subGame: SubGameDraft) => SubGameDraft) =>
    updateGame(gameKey, (game) => ({
      ...game,
      subGames: game.subGames.map((subGame) => (subGame.key === subGameKey ? updater(subGame) : subGame))
    }));

  const removeSubGame = (gameKey: string, subGameKey: string) =>
    updateGame(gameKey, (game) => ({ ...game, subGames: game.subGames.filter((subGame) => subGame.key !== subGameKey) }));

  const addVariant = (gameKey: string, subGameKey: string) =>
    updateSubGame(gameKey, subGameKey, (subGame) => ({ ...subGame, variants: [...subGame.variants, createVariantDraft()] }));

  const updateVariant = (gameKey: string, subGameKey: string, variantKey: string, updater: (variant: VariantDraft) => VariantDraft) =>
    updateSubGame(gameKey, subGameKey, (subGame) => ({
      ...subGame,
      variants: subGame.variants.map((variant) => (variant.key === variantKey ? updater(variant) : variant))
    }));

  const removeVariant = (gameKey: string, subGameKey: string, variantKey: string) =>
    updateSubGame(gameKey, subGameKey, (subGame) => ({
      ...subGame,
      variants: subGame.variants.filter((variant) => variant.key !== variantKey)
    }));

  const toggleGameInLocation = (locationId: string) => {
    if (!selectedGame) return;

    setDraftsByLocation((current) => {
      const next = { ...current };
      const locationDrafts = [...(next[locationId] ?? [])];
      const gameName = selectedGame.name.trim().toLowerCase();
      const existingGameIndex = locationDrafts.findIndex((g) => g.name.trim().toLowerCase() === gameName);

      if (existingGameIndex >= 0) {
        locationDrafts.splice(existingGameIndex, 1);
      } else {
        const deepCopy = (game: GameDraft): GameDraft => ({
          ...game,
          key: createDraftKey(),
          subGames: game.subGames.map((sg) => ({
            ...sg,
            key: createDraftKey(),
            variants: sg.variants.map((v) => ({
              ...v,
              key: createDraftKey()
            }))
          }))
        });
        locationDrafts.push(deepCopy(selectedGame));
      }

      next[locationId] = locationDrafts;
      return next;
    });
  };

  const handleImageChange = async (gameKey: string, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const preview = await readFileAsDataUrl(file);
      updateGame(gameKey, (game) => ({ ...game, imageFile: file, imagePreview: preview }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to read image.");
    } finally {
      event.target.value = "";
    }
  };

  const handleAddGameImageChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const preview = await readFileAsDataUrl(file);
      setNewGameImageFile(file);
      setNewGameImagePreview(preview);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to read image.");
    } finally {
      event.target.value = "";
    }
  };

  const openAddGameModal = () => {
    setError(null);
    setNewGameName("");
    setNewGameImageFile(null);
    setNewGameImagePreview("");
    setNewGameType("our_game");
    setNewGameVendorUserId("");
    setNewGameVendorName("");
    setNewGameVendorBranchId("");
    setShowAddGameModal(true);
  };

  const closeAddGameModal = useCallback(() => {
    setShowAddGameModal(false);
    setNewGameName("");
    setNewGameImageFile(null);
    setNewGameImagePreview("");
    setNewGameType("our_game");
    setNewGameVendorUserId("");
    setNewGameVendorName("");
    setNewGameVendorBranchId("");
  }, []);

  const handleVendorSelection = (userId: string) => {
    setNewGameVendorUserId(userId);
    const vendor = approvedVendors.find((v) => v.createdUserId === userId);
    setNewGameVendorName(vendor ? `${vendor.vendorName} (${vendor.companyName})` : "");
    if (vendor?.branchId) setNewGameVendorBranchId(vendor.branchId);
  };

  const submitAddGameModal = () => {
    const name = newGameName.trim();
    if (!name) {
      setError("Game name is required.");
      return;
    }
    if (newGameType === "vendor_game") {
      if (!newGameVendorUserId) {
        setError("Please select a vendor.");
        return;
      }
      if (!newGameVendorBranchId) {
        setError("Please select a location for the vendor game.");
        return;
      }
    }
    addGame({
      name,
      imageFile: newGameImageFile,
      imagePreview: newGameImagePreview,
      ...(newGameType === "vendor_game"
        ? { gameType: "vendor_game" as GameType, vendorUserId: newGameVendorUserId, vendorName: newGameVendorName, vendorBranchId: newGameVendorBranchId }
        : {})
    });
    closeAddGameModal();
  };

  const openAddSubGameModal = () => {
    setError(null);
    setNewSubGameName("");
    setShowAddSubGameModal(true);
  };

  const closeAddSubGameModal = useCallback(() => {
    setShowAddSubGameModal(false);
    setNewSubGameName("");
  }, []);

  const submitAddSubGameModal = () => {
    const name = newSubGameName.trim();
    if (!name) {
      setError("Sub game name is required.");
      return;
    }
    if (!selectedGame) {
      setError("No game selected.");
      return;
    }
    addSubGame(selectedGame.key, name);
    closeAddSubGameModal();
  };

  const openSubGameDialog = (subGameKey: string, mode: SubGameDialogMode = "variants") => {
    if (!selectedGame) {
      return;
    }
    const target = selectedGame.subGames.find((subGame) => subGame.key === subGameKey);
    if (!target) {
      return;
    }
    setSubGameMenuKey(null);
    setActiveSubGameKey(subGameKey);
    setSubGameDialogMode(mode);
    setActiveVariantKey(target.variants[0]?.key ?? null);
  };

  const closeSubGameDialog = useCallback(() => {
    setActiveSubGameKey(null);
    setActiveVariantKey(null);
    setSubGameDialogMode("variants");
  }, []);

  const handleDeleteSubGame = (subGameKey: string) => {
    if (!selectedGame) return;
    const target = selectedGame.subGames.find((subGame) => subGame.key === subGameKey);
    if (!target) return;
    const gameKey = selectedGame.key;
    setConfirmDialog({
      title: "Delete Sub Game",
      description: `Are you sure you want to delete "${target.name || "Untitled Sub Game"}"? This cannot be undone.`,
      confirmLabel: "Delete",
      onConfirm: () => {
        removeSubGame(gameKey, subGameKey);
        setSubGameMenuKey(null);
        if (activeSubGameKey === subGameKey) closeSubGameDialog();
        setConfirmDialog(null);
      }
    });
  };

  const handleDeleteVariant = (subGameKey: string, variantKey: string) => {
    if (!selectedGame) return;
    const subGame = selectedGame.subGames.find((entry) => entry.key === subGameKey);
    const variant = subGame?.variants.find((entry) => entry.key === variantKey);
    if (!subGame || !variant) return;
    const gameKey = selectedGame.key;
    setConfirmDialog({
      title: "Delete Variant",
      description: `Are you sure you want to delete "${variant.label || "Variant"}"?`,
      confirmLabel: "Delete",
      onConfirm: () => {
        removeVariant(gameKey, subGameKey, variantKey);
        setConfirmDialog(null);
      }
    });
  };

  const handleRemoveGame = () => {
    if (!selectedGame) return;
    const gameKey = selectedGame.key;
    setConfirmDialog({
      title: "Remove Game",
      description: `Remove "${selectedGame.name || "Untitled Game"}" and all its sub games and variants from this location?`,
      confirmLabel: "Remove",
      onConfirm: () => {
        removeGame(gameKey);
        setConfirmDialog(null);
      }
    });
  };

  const validateDrafts = (games: GameDraft[]) => {
    if (games.length === 0) {
      throw new Error("Add at least one game before saving.");
    }
    const gameIds = games.map((game) => createGameDocumentId(game.name));
    if (gameIds.some((entry) => entry === "game")) {
      throw new Error("Every game needs a name before saving.");
    }
    if (new Set(gameIds).size !== gameIds.length) {
      throw new Error("Game names must be unique within a location.");
    }
    games.forEach((game) => {
      if (!game.subGames.length) {
        throw new Error(`Add at least one sub game for ${game.name || "each game"}.`);
      }
      const subGameIds = game.subGames.map((subGame) => createSubGameDocumentId(subGame.name));
      if (subGameIds.some((entry) => entry === "subgame")) {
        throw new Error(`Each sub game inside ${game.name || "a game"} needs a name.`);
      }
      if (new Set(subGameIds).size !== subGameIds.length) {
        throw new Error(`Sub game names must be unique inside ${game.name || "a game"}.`);
      }
      game.subGames.forEach((subGame) => {
        if (!subGame.variants.length) {
          throw new Error(`Add at least one variant for ${subGame.name || "each sub game"}.`);
        }
        const variantIds = subGame.variants.map((variant) => createVariantDocumentId(variant.label));
        if (variantIds.some((entry) => entry === "variant")) {
          throw new Error(`Each variant inside ${subGame.name || "a sub game"} needs a label.`);
        }
        if (new Set(variantIds).size !== variantIds.length) {
          throw new Error(`Variant labels must be unique inside ${subGame.name || "a sub game"}.`);
        }
        subGame.variants.forEach((variant) => {
          const numericMetric = Number(variant.metricValue);
          const numericPrice = Number(variant.price);
          if (!Number.isFinite(numericPrice) || numericPrice < 0) {
            throw new Error(`Enter a valid price for ${variant.label || "each variant"}.`);
          }
          if (!Number.isFinite(numericMetric) || numericMetric <= 0) {
            throw new Error(`Enter a valid duration or laps value for ${variant.label || "each variant"}.`);
          }
        });
      });
    });
  };

  const uploadGameImage = async (locationId: string, game: GameDraft): Promise<string | undefined> => {
    if (!game.imageFile) {
      return game.imageUrl.trim() || undefined;
    }
    const fileName = game.imageFile.name
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_")
      .replace(/[^a-z0-9._-]/g, "");
    const storagePath = `activities/${locationId}/games/${createGameDocumentId(game.name)}/${Date.now()}-${fileName || "image"}`;
    const uploaded = await uploadPipelineFile(storagePath, game.imageFile, "images");
    return uploaded.downloadUrl;
  };

  const handleSave = async () => {
    if (!token || !canManageActivities) {
      setError("Only Owner or Admin can rebuild activities.");
      return;
    }

    setError(null);
    setSuccess(null);

    try {
      validateDrafts(currentDrafts);
      setSaving(true);

      const gamesPayload = [];
      for (const game of currentDrafts) {
        const imageUrl = await uploadGameImage(activeLocation, game);
        gamesPayload.push({
          name: game.name.trim(),
          imageUrl,
          status: game.status,
          metadata: {
            shortDescription: game.shortDescription.trim(),
            longDescription: game.longDescription.trim(),
            ...(game.gameType === "vendor_game" ? {
              gameType: "vendor_game",
              vendorUserId: game.vendorUserId,
              // vendorId is the canonical key read by billing and accounting.
              // Keep it in sync with vendorUserId so both old and new readers work.
              vendorId: game.vendorUserId,
              vendorName: game.vendorName,
              vendorBranchId: game.vendorBranchId
            } : {})
          },
          subGames: game.subGames.map((subGame) => ({
            name: subGame.name.trim(),
            metadata: subGame.notes.trim() ? { notes: subGame.notes.trim() } : {},
            variants: subGame.variants.map((variant) => {
              const numericMetric = Math.max(0, Math.round(Number(variant.metricValue) || 0));
              return {
                label: variant.label.trim(),
                price: Math.max(0, Number(variant.price) || 0),
                durationMinutes: variant.metricType === "duration" ? numericMetric : undefined,
                laps: variant.metricType === "laps" ? numericMetric : undefined,
                active: variant.active,
                metadata: variant.notes.trim() ? { notes: variant.notes.trim() } : {}
              };
            })
          }))
        });
      }

      await activitiesApi.replaceLocationHierarchy(token, {
        locationKey: activeLocation,
        locationName: currentLocationName,
        games: gamesPayload
      });

      await loadHierarchy();
      setSuccess(`Activities rebuilt for ${currentLocationName}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to save activities.");
    } finally {
      setSaving(false);
    }
  };

  const resetLocation = () => {
    setError(null);
    setSuccess(null);
    const location = hierarchy.find((entry) => entry.id === activeLocation);
    setDraftsByLocation((current) => ({
      ...current,
      [activeLocation]: toDrafts(location)
    }));
  };

  const switchToVariantsMode = useCallback(() => setSubGameDialogMode("variants"), []);

  if (!session) {
    return null;
  }

  const allSavedGames = hierarchy.find((entry) => entry.id === activeLocation)?.games ?? [];
  const savedGames = isThirdParty
    ? allSavedGames.filter((game) => game.metadata?.gameType === "vendor_game" && game.metadata?.vendorUserId === session?.user.id)
    : allSavedGames;

  return (
    <ModulePageLayout
      moduleTab="Activities"
      title="Activities"
      subtitle={isThirdParty ? "Games assigned to your vendor account." : "Hierarchical activity builder for Location → Game → SubGame → Variant."}
      breadcrumbs={isThirdParty ? ["Pipeline", "Activities"] : ["Pipeline", "Activities", "Hierarchy"]}
    >
      <div className="ui-section-stack">
        {/* Banners */}
        {view === "combos" ? (
          <FeedbackBanner tone="info" message="Combo mode has been retired. The Activities module now manages a single hierarchical catalog for admin and booking." />
        ) : null}
        <FeedbackBannerStack error={error} success={success} />

        {/* At-a-glance metrics */}
        <SummaryCards items={summaryItems} />

        {/* Location selector + actions */}
        <FilterBar>
          <FilterField label="Location">
            <div className="flex flex-wrap gap-2">
              {availableLocations.map((location) => (
                <button
                  key={location.id}
                  type="button"
                  onClick={() => setActiveLocation(location.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    activeLocation === location.id ? "border-accent/40 bg-accent/10 text-accent" : "border-border bg-panel text-muted hover:text-text"
                  }`}
                >
                  {location.name}
                </button>
              ))}
            </div>
          </FilterField>
          {!isThirdParty ? (
            <div className="ml-auto flex items-end gap-2">
              <button type="button" onClick={resetLocation} disabled={loading || saving} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">
                Reset Draft
              </button>
              <button type="button" onClick={() => void handleSave()} disabled={!canManageActivities || loading || saving} className="ui-btn ui-btn-success min-h-10 px-4 text-sm">
                {saving ? "Saving..." : "Save Hierarchy"}
              </button>
            </div>
          ) : null}
        </FilterBar>

        {/* Game tab bar */}
        <section className="sticky top-2 z-20 ui-toolbar" role="navigation" aria-label="Game selector">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 overflow-x-auto">
              <div className="flex min-w-max items-center gap-2" role="tablist">
                <span className="mr-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted">Game</span>
                {currentDrafts.length === 0 ? (
                  <span className="rounded-full border border-border bg-panel px-3 py-1.5 text-xs text-muted">No games yet</span>
                ) : (
                  currentDrafts.map((game) => (
                    <button
                      key={game.key}
                      type="button"
                      role="tab"
                      aria-selected={selectedGameKey === game.key}
                      onClick={() => setSelectedGameKey(game.key)}
                      className={`ui-btn min-h-9 px-3 py-1.5 text-xs ${
                        selectedGameKey === game.key ? "ui-btn-info" : "ui-btn-neutral"
                      }`}
                    >
                      {game.name.trim() || "Untitled Game"}
                    </button>
                  ))
                )}
              </div>
            </div>
            <button type="button" onClick={openAddGameModal} disabled={!canManageActivities} className={`ui-btn ui-btn-primary min-h-10 px-4 text-sm${isThirdParty ? " hidden" : ""}`}>
              Add Game
            </button>
          </div>
        </section>

        {/* Main content — loading / empty / game detail */}
        <AsyncContent
          loading={loading}
          error={null}
          isEmpty={!selectedGame && currentDrafts.length === 0}
          emptyTitle={isThirdParty ? "No games assigned to you at this location" : `No games configured for ${currentLocationName}`}
          emptyDescription={isThirdParty ? "Check other locations or contact the administrator." : "Start with Add Game, then drill down into sub games and variants before saving."}
          loadingTitle="Loading Activity Hierarchy"
          loadingDescription="Fetching the activity catalog for this location."
          onRetry={() => void loadHierarchy()}
        >
          {selectedGame ? (
            <div className="ui-section-stack">
              {/* A. Game Identity */}
              <DetailPanel title="Game Details">
                <div className="grid gap-4 lg:grid-cols-[minmax(0,320px),1fr]">
                  <div className="relative overflow-hidden rounded-xl border border-border/50 bg-panel">
                    {selectedGame.imagePreview || selectedGame.imageUrl ? (
                      <img src={selectedGame.imagePreview || selectedGame.imageUrl} alt={selectedGame.name || "Game image"} className="h-48 w-full object-cover" />
                    ) : (
                      <div className="flex h-48 items-center justify-center bg-[radial-gradient(circle_at_top,#c7d2fe_0%,transparent_45%),linear-gradient(135deg,#111827,#1f2937)] text-sm font-semibold uppercase tracking-[0.18em] text-white/70">
                        Game Cover
                      </div>
                    )}
                  </div>
                  <div className="space-y-3">
                    {isThirdParty ? (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-border/60 bg-surface/35 p-3">
                          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.06em] text-muted">Game Name</p>
                          <p className="mt-0.5 text-sm font-medium text-text">{selectedGame.name || "—"}</p>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-border/60 bg-surface/35 p-3">
                            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.06em] text-muted">Status</p>
                            <p className="mt-0.5 text-sm font-medium text-text">{selectedGame.status}</p>
                          </div>
                          {selectedGame.vendorBranchId ? (
                            <div className="rounded-xl border border-border/60 bg-surface/35 p-3">
                              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.06em] text-muted">Branch</p>
                              <p className="mt-0.5 text-sm font-medium text-text">{LOCATION_OPTIONS.find((l) => l.id === selectedGame.vendorBranchId)?.name ?? selectedGame.vendorBranchId}</p>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="grid gap-3 md:grid-cols-2">
                          <input
                            type="text"
                            value={selectedGame.name}
                            onChange={(event) => updateGame(selectedGame.key, (current) => ({ ...current, name: event.target.value }))}
                            disabled={!canManageActivities}
                            placeholder="Game Name"
                            className="ui-field min-h-11 w-full"
                          />
                          <select
                            value={selectedGame.status}
                            onChange={(event) => updateGame(selectedGame.key, (current) => ({ ...current, status: event.target.value as GameDraft["status"] }))}
                            disabled={!canManageActivities}
                            className="ui-field min-h-11 w-full"
                          >
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                          </select>
                        </div>
                        {selectedGame.gameType === "vendor_game" ? (
                          <div className="flex items-center gap-2 rounded-lg border border-info/30 bg-info/5 px-3 py-2">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-info" viewBox="0 0 20 20" fill="currentColor"><path d="M13 7H7v6h6V7z" /><path fillRule="evenodd" d="M7 2a1 1 0 012 0v1h2V2a1 1 0 112 0v1h2a2 2 0 012 2v2h1a1 1 0 110 2h-1v2h1a1 1 0 110 2h-1v2a2 2 0 01-2 2h-2v1a1 1 0 11-2 0v-1H9v1a1 1 0 11-2 0v-1H5a2 2 0 01-2-2v-2H2a1 1 0 110-2h1V9H2a1 1 0 010-2h1V5a2 2 0 012-2h2V2zM5 5h10v10H5V5z" clipRule="evenodd" /></svg>
                            <span className="text-xs font-semibold text-info">Vendor Game</span>
                            <span className="text-xs text-muted">— {selectedGame.vendorName}</span>
                          </div>
                        ) : null}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(event) => void handleImageChange(selectedGame.key, event)}
                          disabled={!canManageActivities}
                          className="ui-field min-h-11 w-full py-2.5"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={openAddSubGameModal}
                            disabled={!canManageActivities}
                            className="ui-btn ui-btn-info min-h-10 px-3 text-xs"
                          >
                            Add Sub Game
                          </button>
                          <button
                            type="button"
                            onClick={handleRemoveGame}
                            disabled={!canManageActivities}
                            className="ui-btn ui-btn-danger min-h-10 px-3 text-xs"
                          >
                            Remove Game
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </DetailPanel>

              {/* B. Descriptions (hidden for ThirdParty) */}
              {!isThirdParty ? (
                <DetailPanel title="Descriptions">
                  <div className="grid gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Short Description</label>
                      <input
                        type="text"
                        value={selectedGame.shortDescription}
                        onChange={(event) => updateGame(selectedGame.key, (current) => ({ ...current, shortDescription: event.target.value }))}
                        disabled={!canManageActivities}
                        placeholder="Brief summary of the game..."
                        className="ui-field min-h-11 w-full"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Long Description</label>
                      <textarea
                        value={selectedGame.longDescription}
                        onChange={(event) => updateGame(selectedGame.key, (current) => ({ ...current, longDescription: event.target.value }))}
                        disabled={!canManageActivities}
                        placeholder="Detailed information about the game, rules, requirements, etc."
                        className="ui-field min-h-[120px] w-full resize-y py-3"
                      />
                    </div>
                  </div>
                </DetailPanel>
              ) : null}

              {/* C. Location assignment (hidden for ThirdParty) */}
              {!isThirdParty ? <DetailPanel title="Locations Using This Activity">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {availableLocations.map((location) => {
                    const gameName = selectedGame.name.trim().toLowerCase();
                    const isActive = (draftsByLocation[location.id] ?? []).some(
                      (g) => g.name.trim().toLowerCase() === gameName
                    );
                    const isCurrentLocation = location.id === activeLocation;

                    return (
                      <label
                        key={location.id}
                        className={`flex items-center gap-3 rounded-xl border p-3 transition-all ${
                          isCurrentLocation ? "cursor-not-allowed opacity-50 grayscale-[0.5]" : "cursor-pointer"
                        } ${isActive ? "border-accent/40 bg-accent/5 shadow-sm" : "border-border bg-panel/30 hover:border-accent/20"}`}
                      >
                        <div className="relative flex items-center justify-center">
                          <input
                            type="checkbox"
                            checked={isActive}
                            disabled={isCurrentLocation || !canManageActivities}
                            onChange={() => toggleGameInLocation(location.id)}
                            className="peer h-5 w-5 cursor-pointer appearance-none rounded-md border border-border transition-all checked:border-accent checked:bg-accent hover:border-accent focus:outline-none disabled:cursor-not-allowed"
                          />
                          <svg
                            className="pointer-events-none absolute h-3.5 w-3.5 text-white opacity-0 transition-opacity peer-checked:opacity-100"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </div>
                        <span className="select-none text-xs font-medium text-text">
                          {location.name}
                          {isCurrentLocation && <span className="ml-1.5 text-[10px] italic text-muted">(Current)</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </DetailPanel> : null}

              {/* D. Sub Games */}
              <DetailPanel title="Sub Games">
                {!isThirdParty ? (
                  <div className="mb-4 flex items-center justify-between">
                    <p className="text-xs text-muted">Click a card to manage its variants.</p>
                    <button type="button" onClick={openAddSubGameModal} disabled={!canManageActivities} className="ui-btn ui-btn-info min-h-9 px-3 text-xs">
                      Add Sub Game
                    </button>
                  </div>
                ) : null}
                {selectedGame.subGames.length === 0 ? (
                  <EmptyState title="No sub games yet" description="Add a sub game to start defining variants." />
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                    {selectedGame.subGames.map((subGame) => (
                      <article
                        key={subGame.key}
                        className="group relative rounded-xl border border-border/45 bg-surface shadow-sm transition-all hover:border-info/35 hover:shadow-md"
                      >
                        {!isThirdParty ? (
                          <div className="absolute right-2 top-2 z-10">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSubGameMenuKey((current) => (current === subGame.key ? null : subGame.key));
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/50 text-muted backdrop-blur-sm transition hover:bg-white/75 hover:text-text"
                              aria-label={`Options for ${subGame.name || "sub game"}`}
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
                              </svg>
                            </button>
                            {subGameMenuKey === subGame.key ? (
                              <div className="absolute right-0 mt-2 w-32 rounded-lg border border-border bg-surface py-1 shadow-lg">
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openSubGameDialog(subGame.key, "edit_subgame");
                                  }}
                                  className="block w-full px-4 py-2 text-left text-sm text-text hover:bg-panel/70"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleDeleteSubGame(subGame.key);
                                  }}
                                  disabled={!canManageActivities}
                                  className="block w-full px-4 py-2 text-left text-sm text-critical hover:bg-critical/10 disabled:opacity-50"
                                >
                                  Delete
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        <div onClick={isThirdParty ? undefined : () => openSubGameDialog(subGame.key)} className={isThirdParty ? "" : "cursor-pointer"}>
                          <div className="overflow-hidden rounded-t-xl">
                            <img
                              src={selectedGame.imagePreview || selectedGame.imageUrl || "/placeholder.svg"}
                              alt={subGame.name || "Sub game preview"}
                              className="h-36 w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>
                          <div className="space-y-2 p-3">
                            <h4 className="truncate text-sm font-semibold text-text">
                              {subGame.name.trim() || "Untitled Sub Game"}
                            </h4>
                            <div className="flex flex-wrap gap-1.5">
                              <span className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[0.68rem] font-medium text-muted">
                                {subGame.variants.length} variant{subGame.variants.length !== 1 ? "s" : ""}
                              </span>
                              {subGame.variants.length > 0 ? (
                                <span className="inline-flex items-center rounded-full border border-success/35 px-2 py-0.5 text-[0.68rem] font-medium text-success">
                                  {formatMetric(subGame.variants[0])}
                                </span>
                              ) : null}
                            </div>
                            {subGame.variants.length > 0 ? (
                              <p className="truncate text-[11px] text-muted">
                                {subGame.variants.map((v) => v.label || "Variant").join(", ")}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </DetailPanel>
            </div>
          ) : null}
        </AsyncContent>

        {/* Saved snapshot */}
        <DetailPanel title={isThirdParty ? `Your Games \u2014 ${currentLocationName}` : `Saved Snapshot \u2014 ${currentLocationName}`}>
          {!isThirdParty ? (
            <div className="mb-3 flex items-center justify-end">
              <button type="button" onClick={() => void loadHierarchy()} disabled={loading || saving} className="ui-btn ui-btn-neutral min-h-9 px-3 text-xs">
                Refresh
              </button>
            </div>
          ) : null}
          {savedGames.length === 0 ? (
            <EmptyState title="No saved games" description="No saved hierarchy for this location yet." />
          ) : (
            <div className="space-y-3">
              {savedGames.map((game: ActivityGameTreeRecord) => (
                <div key={game.id} className="rounded-xl border border-border/50 bg-surface/70 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-text">{game.name}</p>
                    <StatusBadge tone={game.status === "Active" ? "success" : "muted"}>{game.status}</StatusBadge>
                  </div>
                  <p className="mt-1 text-xs text-muted">{game.subGames.length} sub game{game.subGames.length !== 1 ? "s" : ""}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {game.subGames.flatMap((subGame) =>
                      subGame.variants.map((variant) => (
                        <span key={`${subGame.id}-${variant.id}`} className="inline-flex items-center rounded-full border border-border bg-panel px-2.5 py-1 text-xs text-text">
                          {subGame.name} | {variant.label} | {formatSavedMetric(variant)}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </DetailPanel>
      </div>

      {/* ----------------------------------------------------------------- */}
      {/* Modals                                                            */}
      {/* ----------------------------------------------------------------- */}

      {/* Variants list dialog */}
      <ModalShell
        open={!!selectedGame && !!activeSubGame && subGameDialogMode === "variants"}
        onClose={closeSubGameDialog}
        maxWidth="max-w-2xl"
      >
        <div className="border-b border-border px-6 py-4">
          <h3 className="font-display text-xl tracking-tight text-text">{activeSubGame?.name.trim() || "Untitled Sub Game"} Variants</h3>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-6">
          <div className="flex flex-wrap gap-3">
            {activeSubGame?.variants.map((variant) => (
              <div
                key={variant.key}
                className="flex items-center gap-3 rounded-xl border border-border bg-panel/30 px-4 py-2.5 transition-colors hover:bg-panel/50"
              >
                <span className="text-sm font-medium text-text">
                  {variant.label || "Variant"} – ₹{variant.price || "0"}
                </span>
                <div className="flex items-center gap-2 border-l border-border pl-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveVariantKey(variant.key);
                      setSubGameDialogMode("edit_variant");
                    }}
                    className="text-muted transition hover:text-accent"
                    aria-label="Edit variant"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                      <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => activeSubGame && handleDeleteVariant(activeSubGame.key, variant.key)}
                    disabled={!canManageActivities}
                    className="text-muted transition hover:text-critical disabled:opacity-50"
                    aria-label="Delete variant"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm4 0a1 1 0 012 0v6a1 1 0 11-2 0V8z" clipRule="evenodd" />
                    </svg>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-border px-6 py-4">
          <button type="button" onClick={closeSubGameDialog} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">
            Close
          </button>
          <button
            type="button"
            onClick={() => selectedGame && activeSubGame && addVariant(selectedGame.key, activeSubGame.key)}
            disabled={!canManageActivities}
            className="ui-btn ui-btn-primary min-h-10 px-4 text-sm"
          >
            Add New Variant
          </button>
        </div>
      </ModalShell>

      {/* Edit sub game dialog */}
      <ModalShell
        open={!!selectedGame && !!activeSubGame && subGameDialogMode === "edit_subgame"}
        onClose={closeSubGameDialog}
        maxWidth="max-w-sm"
      >
        <div className="border-b border-border px-6 py-4">
          <h3 className="font-display text-lg tracking-tight text-text">Edit Sub Game</h3>
        </div>
        <div className="space-y-4 p-6">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Sub Game Name</label>
            <input
              type="text"
              value={activeSubGame?.name ?? ""}
              onChange={(event) => selectedGame && activeSubGame && updateSubGame(selectedGame.key, activeSubGame.key, (current) => ({ ...current, name: event.target.value }))}
              disabled={!canManageActivities}
              placeholder="Enter name..."
              className="ui-field min-h-11 w-full"
              autoFocus
            />
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-border px-6 py-4">
          <button type="button" onClick={closeSubGameDialog} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">Cancel</button>
          <button type="button" onClick={closeSubGameDialog} className="ui-btn ui-btn-primary min-h-10 px-4 text-sm">Save</button>
        </div>
      </ModalShell>

      {/* Edit variant dialog */}
      <ModalShell
        open={!!selectedGame && !!activeSubGame && subGameDialogMode === "edit_variant"}
        onClose={switchToVariantsMode}
        maxWidth="max-w-2xl"
      >
        <div className="border-b border-border px-6 py-4">
          <h3 className="font-display text-lg tracking-tight text-text">Edit Variant</h3>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-6">
          {activeVariant ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Variant Label</label>
                <input
                  type="text"
                  value={activeVariant.label}
                  onChange={(event) => selectedGame && activeSubGame && updateVariant(selectedGame.key, activeSubGame.key, activeVariant.key, (current) => ({ ...current, label: event.target.value }))}
                  disabled={!canManageActivities}
                  placeholder="Variant Label"
                  className="ui-field min-h-11 w-full"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Price</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={activeVariant.price}
                  onChange={(event) => selectedGame && activeSubGame && updateVariant(selectedGame.key, activeSubGame.key, activeVariant.key, (current) => ({ ...current, price: event.target.value }))}
                  disabled={!canManageActivities}
                  placeholder="Price"
                  className="ui-field min-h-11 w-full"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Metric Type</label>
                <select
                  value={activeVariant.metricType}
                  onChange={(event) => selectedGame && activeSubGame && updateVariant(selectedGame.key, activeSubGame.key, activeVariant.key, (current) => ({ ...current, metricType: event.target.value as VariantMetric }))}
                  disabled={!canManageActivities}
                  className="ui-field min-h-11 w-full"
                >
                  <option value="duration">Duration</option>
                  <option value="laps">Laps</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">
                  {activeVariant.metricType === "laps" ? "Laps" : "Duration (min)"}
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={activeVariant.metricValue}
                  onChange={(event) => selectedGame && activeSubGame && updateVariant(selectedGame.key, activeSubGame.key, activeVariant.key, (current) => ({ ...current, metricValue: event.target.value }))}
                  disabled={!canManageActivities}
                  placeholder={activeVariant.metricType === "laps" ? "Laps" : "Duration"}
                  className="ui-field min-h-11 w-full"
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Notes</label>
                <input
                  type="text"
                  value={activeVariant.notes}
                  onChange={(event) => selectedGame && activeSubGame && updateVariant(selectedGame.key, activeSubGame.key, activeVariant.key, (current) => ({ ...current, notes: event.target.value }))}
                  disabled={!canManageActivities}
                  placeholder="Variant metadata / notes"
                  className="ui-field min-h-11 w-full"
                />
              </div>
              <div className="flex items-center gap-3 text-xs text-muted">
                <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-text">
                  <input
                    type="checkbox"
                    checked={activeVariant.active}
                    onChange={(event) => selectedGame && activeSubGame && updateVariant(selectedGame.key, activeSubGame.key, activeVariant.key, (current) => ({ ...current, active: event.target.checked }))}
                    disabled={!canManageActivities}
                  />
                  Active
                </label>
                <span>ID: {createVariantDocumentId(activeVariant.label)}</span>
              </div>
            </div>
          ) : (
            <EmptyState title="No variant selected" description="Select a variant to edit." />
          )}
        </div>
        <div className="flex justify-end gap-3 border-t border-border px-6 py-4">
          <button type="button" onClick={switchToVariantsMode} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => activeSubGame && activeVariant && handleDeleteVariant(activeSubGame.key, activeVariant.key)}
            disabled={!canManageActivities || !activeVariant}
            className="ui-btn ui-btn-danger min-h-10 px-4 text-sm"
          >
            Delete Variant
          </button>
          <button type="button" onClick={switchToVariantsMode} className="ui-btn ui-btn-primary min-h-10 px-4 text-sm">
            Save
          </button>
        </div>
      </ModalShell>

      {/* Add game modal */}
      <ModalShell open={showAddGameModal} onClose={closeAddGameModal} maxWidth="max-w-[520px]">
        <div className="border-b border-border px-6 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Add Game</p>
          <h3 className="mt-1 font-display text-lg tracking-tight text-text">Create Level-1 Game</h3>
        </div>
        <div className="space-y-4 p-6">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Game Type</label>
            <select
              value={newGameType}
              onChange={(event) => {
                const value = event.target.value as GameType;
                setNewGameType(value);
                if (value === "our_game") {
                  setNewGameVendorUserId("");
                  setNewGameVendorName("");
                  setNewGameVendorBranchId("");
                }
              }}
              className="ui-field min-h-11 w-full"
            >
              <option value="our_game">Our Game</option>
              <option value="vendor_game">Vendor Game</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Game Name</label>
            <input type="text" value={newGameName} onChange={(event) => setNewGameName(event.target.value)} placeholder="Game Name" className="ui-field min-h-11 w-full" autoFocus />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Cover Image</label>
            <input type="file" accept="image/*" onChange={(event) => void handleAddGameImageChange(event)} className="ui-field min-h-11 w-full py-2.5" />
          </div>
          {newGameImagePreview ? (
            <div className="overflow-hidden rounded-xl border border-border">
              <img src={newGameImagePreview} alt="New game preview" className="h-40 w-full object-cover" />
            </div>
          ) : null}
          {newGameType === "vendor_game" ? (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Location (Branch)</label>
                <select
                  value={newGameVendorBranchId}
                  onChange={(event) => {
                    setNewGameVendorBranchId(event.target.value);
                    setNewGameVendorUserId("");
                    setNewGameVendorName("");
                  }}
                  className="ui-field min-h-11 w-full"
                >
                  <option value="">Select Branch...</option>
                  {LOCATION_OPTIONS.map((loc) => (
                    <option key={loc.id} value={loc.id}>{loc.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Vendor Name</label>
                <select
                  value={newGameVendorUserId}
                  onChange={(event) => handleVendorSelection(event.target.value)}
                  className="ui-field min-h-11 w-full"
                >
                  <option value="">Select Vendor...</option>
                  {approvedVendors
                    .filter((vendor) => !newGameVendorBranchId || vendor.branchId === newGameVendorBranchId)
                    .map((vendor) => (
                    <option key={vendor.id} value={vendor.createdUserId ?? ""}>
                      {vendor.vendorName} — {vendor.companyName}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
          <button type="button" onClick={closeAddGameModal} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">Cancel</button>
          <button type="button" onClick={submitAddGameModal} disabled={!canManageActivities} className="ui-btn ui-btn-primary min-h-10 px-4 text-sm">Save</button>
        </div>
      </ModalShell>

      {/* Add sub game modal */}
      <ModalShell open={showAddSubGameModal} onClose={closeAddSubGameModal} maxWidth="max-w-sm">
        <div className="border-b border-border px-6 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Add Sub Game</p>
          <h3 className="mt-1 font-display text-lg tracking-tight text-text">Create Sub Game</h3>
        </div>
        <div className="space-y-4 p-6">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Sub Game Name</label>
            <input
              type="text"
              value={newSubGameName}
              onChange={(event) => setNewSubGameName(event.target.value)}
              placeholder="Enter name..."
              className="ui-field min-h-11 w-full"
              autoFocus
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
          <button type="button" onClick={closeAddSubGameModal} className="ui-btn ui-btn-neutral min-h-10 px-4 text-sm">Cancel</button>
          <button type="button" onClick={submitAddSubGameModal} disabled={!canManageActivities} className="ui-btn ui-btn-primary min-h-10 px-4 text-sm">
            Create
          </button>
        </div>
      </ModalShell>

      {/* Confirm dialog for destructive actions */}
      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title ?? ""}
        description={confirmDialog?.description ?? ""}
        confirmLabel={confirmDialog?.confirmLabel ?? "Confirm"}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />
    </ModulePageLayout>
  );
};

export default ActivitiesModule;
