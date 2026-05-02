import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { initializeFirestore } from "../lib/firebase";
import {
  ActivityGameTreeRecord,
  ActivityLocationTreeRecord,
  ActivityRecord,
  ActivitySubGameTreeRecord,
  ActivityVariantTreeRecord,
  BranchLocationKey
} from "./types";
import { getFirestoreSessionUser, isPrivilegedRole } from "./firestore-session";

const LOCATIONS_COLLECTION = "locations";
const GAMES_SUBCOLLECTION = "games";
const SUBGAMES_SUBCOLLECTION = "subgames";
const VARIANTS_SUBCOLLECTION = "variants";

const LEGACY_ACTIVITIES_COLLECTION = "Activities";
const LEGACY_ACTIVITY_CATALOG_COLLECTION = "activityCatalog";
const LEGACY_LOCATION_ACTIVITIES_SUBCOLLECTION = "activities";
const LEGACY_LOCATION_SUBTYPES_SUBCOLLECTION = "subtypes";

const USE_FIRESTORE_ACTIVITIES = import.meta.env.VITE_USE_FIRESTORE_ACTIVITIES !== "false";

interface FirestoreLocationDocument {
  id?: string;
  name?: string;
  branchId?: string;
  locationKey?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface FirestoreGameDocument {
  id?: string;
  name?: string;
  imageUrl?: string;
  status?: string | boolean | number;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface FirestoreSubGameDocument {
  id?: string;
  name?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface FirestoreVariantDocument {
  id?: string;
  label?: string;
  price?: number | string;
  duration?: number | string;
  durationMinutes?: number | string;
  laps?: number | string;
  active?: boolean | string | number;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

const LOCATION_LABELS: Record<string, string> = {
  "0": "Visakhapatnam",
  "1": "Kakinada",
  "2": "Rajahmundry"
};

const nowIso = (): string => new Date().toISOString();

const toOptionalString = (value: unknown): string | undefined => {
  const text = String(value ?? "").trim();
  return text ? text : undefined;
};

const toNumber = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
};

const toStatus = (value: unknown): "Active" | "Inactive" => {
  if (typeof value === "boolean") {
    return value ? "Active" : "Inactive";
  }
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized || normalized === "active" || normalized === "0" || normalized === "true") {
    return "Active";
  }
  return "Inactive";
};

const toBoolean = (value: unknown, fallback = true): boolean => {
  if (typeof value === "boolean") {
    return value;
  }
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) {
    return fallback;
  }
  if (["true", "1", "active", "yes"].includes(normalized)) {
    return true;
  }
  if (["false", "0", "inactive", "no"].includes(normalized)) {
    return false;
  }
  return fallback;
};

const isPermissionDeniedError = (error: unknown): boolean => {
  const code = String((error as { code?: unknown })?.code ?? "").toLowerCase();
  const message = String((error as { message?: unknown })?.message ?? "").toLowerCase();
  return code.includes("permission-denied") || message.includes("missing or insufficient permissions");
};

const compactDocData = <T extends Record<string, unknown>>(data: T): T =>
  Object.entries(data).reduce((accumulator, [key, value]) => {
    if (value !== undefined) {
      accumulator[key as keyof T] = value as T[keyof T];
    }
    return accumulator;
  }, {} as T);

const normalizeCompactId = (value: string, fallback: string): string => {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  return normalized || fallback;
};

const normalizeUnderscoreId = (value: string, fallback: string): string => {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\\/]+/g, " ")
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || fallback;
};

export const createGameDocumentId = (name: string): string => normalizeCompactId(name, "game");

export const createSubGameDocumentId = (name: string): string => normalizeUnderscoreId(name, "subgame");

export const createVariantDocumentId = (label: string): string => {
  const normalized = String(label ?? "").trim().toLowerCase();
  const firstNumber = normalized.match(/\d+/)?.[0];
  if (firstNumber) {
    if (normalized.includes("lap")) {
      return `lap_${firstNumber}`;
    }
    if (normalized.includes("round")) {
      return `round_${firstNumber}`;
    }
    if (/(hour|hr|min|minute|sec)/.test(normalized)) {
      return `duration_${firstNumber}`;
    }
  }
  return normalizeUnderscoreId(label, "variant");
};

const createLocationDocumentId = (locationKey: string, locationName: string): string => {
  const normalizedKey = String(locationKey ?? "").trim();
  if (normalizedKey) {
    return normalizedKey;
  }
  return normalizeUnderscoreId(locationName, "location");
};

const buildActivityId = (locationId: string, gameId: string, subGameId: string, variantId: string): string =>
  `activity__${locationId}__${gameId}__${subGameId}__${variantId}`;

const parseActivityId = (
  activityId: string
): { locationId: string; gameId: string; subGameId: string; variantId: string } | null => {
  const parts = String(activityId ?? "").split("__").filter(Boolean);
  if (parts.length !== 5 || parts[0] !== "activity") {
    return null;
  }
  return {
    locationId: parts[1],
    gameId: parts[2],
    subGameId: parts[3],
    variantId: parts[4]
  };
};

const resolveLocationName = (locationId: string, data?: FirestoreLocationDocument): string =>
  String(data?.name ?? LOCATION_LABELS[locationId] ?? locationId).trim() || "Location";

const getFirestore = () => {
  if (!USE_FIRESTORE_ACTIVITIES) {
    return null;
  }
  return initializeFirestore();
};

const getLocationRef = (locationId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return null;
  }
  return doc(firestore, LOCATIONS_COLLECTION, locationId);
};

const getGameRef = (locationId: string, gameId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return null;
  }
  return doc(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION, gameId);
};

const getSubGameRef = (locationId: string, gameId: string, subGameId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return null;
  }
  return doc(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION, gameId, SUBGAMES_SUBCOLLECTION, subGameId);
};

const getVariantRef = (locationId: string, gameId: string, subGameId: string, variantId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return null;
  }
  return doc(
    firestore,
    LOCATIONS_COLLECTION,
    locationId,
    GAMES_SUBCOLLECTION,
    gameId,
    SUBGAMES_SUBCOLLECTION,
    subGameId,
    VARIANTS_SUBCOLLECTION,
    variantId
  );
};

const sortByCreatedAtThenName = <T extends { createdAt: string; name?: string; label?: string }>(items: T[]): T[] =>
  [...items].sort((left, right) => {
    const createdCompare = left.createdAt.localeCompare(right.createdAt);
    if (createdCompare !== 0) {
      return createdCompare;
    }
    return String(left.name ?? left.label ?? "").localeCompare(String(right.name ?? right.label ?? ""));
  });

const toVariantRecord = (data: FirestoreVariantDocument, locationId: string, game: ActivityGameTreeRecord, subGame: ActivitySubGameTreeRecord): ActivityRecord => {
  const durationMinutes = toNumber(data.durationMinutes ?? data.duration);
  const laps = toNumber(data.laps);
  const createdAt = String(data.createdAt ?? subGame.createdAt ?? game.createdAt ?? nowIso());
  const updatedAt = String(data.updatedAt ?? createdAt);
  const label = String(data.label ?? "Variant").trim() || "Variant";
  const active = toBoolean(data.active, true) && game.status === "Active";
  const bookingName = [game.name, subGame.name, label].filter(Boolean).join(" • ");

  return {
    id: buildActivityId(locationId, game.id, subGame.id, String(data.id ?? "")),
    locationKey: locationId,
    locationName: LOCATION_LABELS[locationId] ?? locationId,
    name: label,
    type: game.name,
    durationMinutes: Math.max(0, Math.round(durationMinutes ?? 0)),
    price: Math.max(0, toNumber(data.price) ?? 0),
    status: active ? "Active" : "Inactive",
    activityId: game.id,
    activityName: game.name,
    gameId: game.id,
    gameName: game.name,
    subTypeId: subGame.id,
    subTypeName: subGame.name,
    subGameId: subGame.id,
    subGameName: subGame.name,
    variantId: String(data.id ?? ""),
    variantName: label,
    variantLabel: label,
    imageUrl: game.imageUrl,
    laps,
    bookingName,
    hierarchyPath: [game.name, subGame.name, label],
    bookingMeta: data.metadata,
    // Read vendorId from metadata.vendorId (canonical) with fallback to metadata.vendorUserId
    // (legacy key written by ActivitiesModule before the vendorId normalisation fix).
    vendorId: (typeof game.metadata?.vendorId === "string" && game.metadata.vendorId
      ? game.metadata.vendorId
      : (typeof game.metadata?.vendorUserId === "string" && game.metadata.vendorUserId
          ? game.metadata.vendorUserId
          : undefined)),
    createdAt,
    updatedAt
  };
};

const readVariants = async (locationId: string, game: ActivityGameTreeRecord, subGame: ActivitySubGameTreeRecord): Promise<ActivityVariantTreeRecord[]> => {
  const firestore = getFirestore();
  if (!firestore) {
    return [];
  }

  const snapshot = await getDocs(
    collection(
      firestore,
      LOCATIONS_COLLECTION,
      locationId,
      GAMES_SUBCOLLECTION,
      game.id,
      SUBGAMES_SUBCOLLECTION,
      subGame.id,
      VARIANTS_SUBCOLLECTION
    )
  );

  return sortByCreatedAtThenName(
    snapshot.docs.map((variantDoc) => {
      const data = variantDoc.data() as FirestoreVariantDocument;
      const createdAt = String(data.createdAt ?? subGame.createdAt ?? game.createdAt ?? nowIso());
      const updatedAt = String(data.updatedAt ?? createdAt);
      return {
        id: variantDoc.id,
        label: String(data.label ?? "Variant").trim() || "Variant",
        price: Math.max(0, toNumber(data.price) ?? 0),
        durationMinutes: toNumber(data.durationMinutes ?? data.duration),
        laps: toNumber(data.laps),
        active: toBoolean(data.active, true),
        metadata: data.metadata && typeof data.metadata === "object" ? data.metadata : undefined,
        createdAt,
        updatedAt
      };
    })
  );
};

const readSubGames = async (locationId: string, game: ActivityGameTreeRecord): Promise<ActivitySubGameTreeRecord[]> => {
  const firestore = getFirestore();
  if (!firestore) {
    return [];
  }

  const snapshot = await getDocs(collection(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION, game.id, SUBGAMES_SUBCOLLECTION));

  const subGames = await Promise.all(
    snapshot.docs.map(async (subGameDoc) => {
      const data = subGameDoc.data() as FirestoreSubGameDocument;
      const createdAt = String(data.createdAt ?? game.createdAt ?? nowIso());
      const updatedAt = String(data.updatedAt ?? createdAt);
      const subGame: ActivitySubGameTreeRecord = {
        id: subGameDoc.id,
        name: String(data.name ?? "Sub Game").trim() || "Sub Game",
        metadata: data.metadata && typeof data.metadata === "object" ? data.metadata : undefined,
        variants: [],
        createdAt,
        updatedAt
      };
      return {
        ...subGame,
        variants: await readVariants(locationId, game, subGame)
      };
    })
  );

  return sortByCreatedAtThenName(subGames);
};

const readGames = async (locationId: string): Promise<ActivityGameTreeRecord[]> => {
  const firestore = getFirestore();
  if (!firestore) {
    return [];
  }

  const snapshot = await getDocs(collection(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION));

  const games = await Promise.all(
    snapshot.docs.map(async (gameDoc) => {
      const data = gameDoc.data() as FirestoreGameDocument;
      const createdAt = String(data.createdAt ?? nowIso());
      const updatedAt = String(data.updatedAt ?? createdAt);
      const game: ActivityGameTreeRecord = {
        id: gameDoc.id,
        name: String(data.name ?? "Game").trim() || "Game",
        imageUrl: toOptionalString(data.imageUrl),
        status: toStatus(data.status),
        metadata: data.metadata && typeof data.metadata === "object" ? (data.metadata as Record<string, unknown>) : undefined,
        subGames: [],
        createdAt,
        updatedAt
      };
      return {
        ...game,
        subGames: await readSubGames(locationId, game)
      };
    })
  );

  return sortByCreatedAtThenName(games);
};

export const listFirestoreActivityHierarchy = async (locationKey?: BranchLocationKey): Promise<ActivityLocationTreeRecord[]> => {
  const firestore = getFirestore();
  if (!firestore) {
    throw new Error("Firestore activities is not configured.");
  }

  let snapshot;
  try {
    snapshot = await getDocs(collection(firestore, LOCATIONS_COLLECTION));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error("Firestore rules are blocking `locations/*`. Deploy `firestore.rules` to the `pipeline` database, then reload the Activities module.");
    }
    throw error;
  }
  const filteredDocs = locationKey
    ? snapshot.docs.filter((entry) => entry.id === locationKey || String((entry.data() as FirestoreLocationDocument).branchId ?? "").trim() === locationKey)
    : snapshot.docs;

  const locations = await Promise.all(
    filteredDocs.map(async (locationDoc) => {
      const data = locationDoc.data() as FirestoreLocationDocument;
      const createdAt = String(data.createdAt ?? nowIso());
      const updatedAt = String(data.updatedAt ?? createdAt);
      const locationId = String(data.branchId ?? data.locationKey ?? locationDoc.id).trim() || locationDoc.id;
      return {
        id: locationId,
        name: resolveLocationName(locationDoc.id, data),
        games: await readGames(locationDoc.id),
        createdAt,
        updatedAt
      } satisfies ActivityLocationTreeRecord;
    })
  );

  return locations.sort((left, right) => left.id.localeCompare(right.id));
};

const flattenHierarchy = (locations: ActivityLocationTreeRecord[]): Record<BranchLocationKey, ActivityRecord[]> =>
  locations.reduce<Record<BranchLocationKey, ActivityRecord[]>>((accumulator, location) => {
    accumulator[location.id] = location.games.flatMap((game) =>
      game.subGames.flatMap((subGame) =>
        subGame.variants.map((variant) =>
          toVariantRecord(
            {
              id: variant.id,
              label: variant.label,
              price: variant.price,
              durationMinutes: variant.durationMinutes,
              laps: variant.laps,
              active: variant.active,
              metadata: variant.metadata,
              createdAt: variant.createdAt,
              updatedAt: variant.updatedAt
            },
            location.id,
            game,
            subGame
          )
        )
      )
    );
    return accumulator;
  }, {});

export const isFirestoreActivitiesActive = (): boolean => Boolean(getFirestore());

export const listFirestoreActivities = async (): Promise<Record<BranchLocationKey, ActivityRecord[]>> => {
  const locations = await listFirestoreActivityHierarchy();
  return flattenHierarchy(locations);
};

const ensureUniqueIds = (entries: string[], label: string) => {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry)) {
      throw new Error(`Duplicate ${label} id detected: ${entry}`);
    }
    seen.add(entry);
  }
};

const deleteVariantDocs = async (locationId: string, gameId: string, subGameId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return;
  }
  const snapshot = await getDocs(
    collection(
      firestore,
      LOCATIONS_COLLECTION,
      locationId,
      GAMES_SUBCOLLECTION,
      gameId,
      SUBGAMES_SUBCOLLECTION,
      subGameId,
      VARIANTS_SUBCOLLECTION
    )
  );
  await Promise.all(snapshot.docs.map((entry) => deleteDoc(entry.ref)));
};

const deleteGameTree = async (locationId: string, gameId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return;
  }
  const subGamesSnapshot = await getDocs(collection(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION, gameId, SUBGAMES_SUBCOLLECTION));
  for (const subGame of subGamesSnapshot.docs) {
    await deleteVariantDocs(locationId, gameId, subGame.id);
    await deleteDoc(subGame.ref);
  }
  const gameRef = getGameRef(locationId, gameId);
  if (gameRef) {
    await deleteDoc(gameRef);
  }
};

const clearLegacyLocationActivities = async (locationId: string) => {
  const firestore = getFirestore();
  if (!firestore) {
    return;
  }

  try {
    const activitySnapshot = await getDocs(collection(firestore, LOCATIONS_COLLECTION, locationId, LEGACY_LOCATION_ACTIVITIES_SUBCOLLECTION));
    for (const activityDoc of activitySnapshot.docs) {
      const directVariants = await getDocs(
        collection(
          firestore,
          LOCATIONS_COLLECTION,
          locationId,
          LEGACY_LOCATION_ACTIVITIES_SUBCOLLECTION,
          activityDoc.id,
          VARIANTS_SUBCOLLECTION
        )
      ).catch(() => null);
      if (directVariants) {
        await Promise.all(directVariants.docs.map((entry) => deleteDoc(entry.ref)));
      }

      const subtypes = await getDocs(
        collection(
          firestore,
          LOCATIONS_COLLECTION,
          locationId,
          LEGACY_LOCATION_ACTIVITIES_SUBCOLLECTION,
          activityDoc.id,
          LEGACY_LOCATION_SUBTYPES_SUBCOLLECTION
        )
      ).catch(() => null);

      if (subtypes) {
        for (const subtypeDoc of subtypes.docs) {
          const subtypeVariants = await getDocs(
            collection(
              firestore,
              LOCATIONS_COLLECTION,
              locationId,
              LEGACY_LOCATION_ACTIVITIES_SUBCOLLECTION,
              activityDoc.id,
              LEGACY_LOCATION_SUBTYPES_SUBCOLLECTION,
              subtypeDoc.id,
              VARIANTS_SUBCOLLECTION
            )
          ).catch(() => null);
          if (subtypeVariants) {
            await Promise.all(subtypeVariants.docs.map((entry) => deleteDoc(entry.ref)));
          }
          await deleteDoc(subtypeDoc.ref);
        }
      }

      await deleteDoc(activityDoc.ref);
    }
  } catch {
    // Legacy location collections may not exist.
  }
};

const clearLegacyCollections = async () => {
  const firestore = getFirestore();
  if (!firestore) {
    return;
  }

  try {
    const legacyActivities = await getDocs(collection(firestore, LEGACY_ACTIVITIES_COLLECTION));
    for (const legacyDoc of legacyActivities.docs) {
      const nestedGames = await getDocs(collection(firestore, LEGACY_ACTIVITIES_COLLECTION, legacyDoc.id, "games")).catch(() => null);
      if (nestedGames) {
        await Promise.all(nestedGames.docs.map((entry) => deleteDoc(entry.ref)));
      }
      await deleteDoc(legacyDoc.ref);
    }
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      return;
    }
    // Legacy root may not exist.
  }

  try {
    const legacyCatalog = await getDocs(collection(firestore, LEGACY_ACTIVITY_CATALOG_COLLECTION));
    await Promise.all(legacyCatalog.docs.map((entry) => deleteDoc(entry.ref)));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      return;
    }
    // Legacy catalog may not exist.
  }
};

export const replaceFirestoreLocationHierarchy = async (
  token: string,
  payload: {
    locationKey: BranchLocationKey;
    locationName?: string;
    games: Array<{
      name: string;
      imageUrl?: string;
      status: "Active" | "Inactive";
      metadata?: Record<string, unknown>;
      subGames: Array<{
        name: string;
        metadata?: Record<string, unknown>;
        variants: Array<{
          label: string;
          price: number;
          durationMinutes?: number;
          laps?: number;
          active: boolean;
          metadata?: Record<string, unknown>;
        }>;
      }>;
    }>;
  }
): Promise<ActivityLocationTreeRecord> => {
  const firestore = getFirestore();
  if (!firestore) {
    throw new Error("Firestore activities is not configured.");
  }

  const user = await getFirestoreSessionUser(token);
  if (!isPrivilegedRole(user.role)) {
    throw new Error("Only Owner or Admin can rebuild activities.");
  }

  const locationId = createLocationDocumentId(payload.locationKey, payload.locationName ?? "");
  const locationName = String(payload.locationName ?? LOCATION_LABELS[locationId] ?? payload.locationKey).trim() || "Location";
  const locationRef = getLocationRef(locationId);
  if (!locationRef) {
    throw new Error("Firestore activities is not configured.");
  }

  const existingLocation = await getDoc(locationRef);
  const locationCreatedAt = String((existingLocation.data() as FirestoreLocationDocument | undefined)?.createdAt ?? nowIso());
  const updatedAt = nowIso();

  const gameIds = payload.games.map((game) => createGameDocumentId(game.name));
  ensureUniqueIds(gameIds, "game");

  for (const game of payload.games) {
    const subGameIds = game.subGames.map((subGame) => createSubGameDocumentId(subGame.name));
    ensureUniqueIds(subGameIds, `sub game in ${game.name}`);

    for (const subGame of game.subGames) {
      const variantIds = subGame.variants.map((variant) => createVariantDocumentId(variant.label));
      ensureUniqueIds(variantIds, `variant in ${game.name} / ${subGame.name}`);
    }
  }
  const incomingGameIds = new Set(gameIds);

  await setDoc(locationRef, compactDocData({
    name: locationName,
    branchId: payload.locationKey,
    locationKey: payload.locationKey,
    createdAt: locationCreatedAt,
    updatedAt
  }));

  for (const game of payload.games) {
    const gameId = createGameDocumentId(game.name);
    const gameRef = getGameRef(locationId, gameId);
    if (!gameRef) {
      throw new Error("Firestore activities is not configured.");
    }

    const gameSnapshot = await getDoc(gameRef);
    const gameCreatedAt = String((gameSnapshot.data() as FirestoreGameDocument | undefined)?.createdAt ?? updatedAt);

    await setDoc(gameRef, compactDocData({
      name: game.name.trim(),
      imageUrl: toOptionalString(game.imageUrl),
      status: game.status,
      metadata: game.metadata ?? {},
      createdAt: gameCreatedAt,
      updatedAt
    }));

    const existingSubGameSnapshot = await getDocs(
      collection(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION, gameId, SUBGAMES_SUBCOLLECTION)
    );
    const incomingSubGameIds = new Set(game.subGames.map((subGame) => createSubGameDocumentId(subGame.name)));

    for (const subGame of game.subGames) {
      const subGameId = createSubGameDocumentId(subGame.name);
      const subGameRef = getSubGameRef(locationId, gameId, subGameId);
      if (!subGameRef) {
        throw new Error("Firestore activities is not configured.");
      }

      const subGameSnapshot = await getDoc(subGameRef);
      const subGameCreatedAt = String((subGameSnapshot.data() as FirestoreSubGameDocument | undefined)?.createdAt ?? updatedAt);

      await setDoc(subGameRef, compactDocData({
        name: subGame.name.trim(),
        metadata: subGame.metadata ?? {},
        createdAt: subGameCreatedAt,
        updatedAt
      }));

      const existingVariantSnapshot = await getDocs(
        collection(
          firestore,
          LOCATIONS_COLLECTION,
          locationId,
          GAMES_SUBCOLLECTION,
          gameId,
          SUBGAMES_SUBCOLLECTION,
          subGameId,
          VARIANTS_SUBCOLLECTION
        )
      );
      const incomingVariantIds = new Set(subGame.variants.map((variant) => createVariantDocumentId(variant.label)));

      for (const variant of subGame.variants) {
        const variantId = createVariantDocumentId(variant.label);
        const variantRef = getVariantRef(locationId, gameId, subGameId, variantId);
        if (!variantRef) {
          throw new Error("Firestore activities is not configured.");
        }

        const variantSnapshot = await getDoc(variantRef);
        const variantCreatedAt = String((variantSnapshot.data() as FirestoreVariantDocument | undefined)?.createdAt ?? updatedAt);

        await setDoc(variantRef, compactDocData({
          label: variant.label.trim(),
          price: Math.max(0, Number(variant.price) || 0),
          durationMinutes:
            typeof variant.durationMinutes === "number" && Number.isFinite(variant.durationMinutes)
              ? Math.max(0, Math.round(variant.durationMinutes))
              : undefined,
          laps: typeof variant.laps === "number" && Number.isFinite(variant.laps) ? Math.max(0, Math.round(variant.laps)) : undefined,
          active: Boolean(variant.active),
          metadata: variant.metadata ?? {},
          createdAt: variantCreatedAt,
          updatedAt
        }));
      }

      for (const existingVariant of existingVariantSnapshot.docs) {
        if (!incomingVariantIds.has(existingVariant.id)) {
          await deleteDoc(existingVariant.ref);
        }
      }
    }

    for (const existingSubGame of existingSubGameSnapshot.docs) {
      if (!incomingSubGameIds.has(existingSubGame.id)) {
        await deleteVariantDocs(locationId, gameId, existingSubGame.id);
        await deleteDoc(existingSubGame.ref);
      }
    }
  }

  const existingGamesSnapshot = await getDocs(collection(firestore, LOCATIONS_COLLECTION, locationId, GAMES_SUBCOLLECTION));
  for (const existingGame of existingGamesSnapshot.docs) {
    if (!incomingGameIds.has(existingGame.id)) {
      await deleteGameTree(locationId, existingGame.id);
    }
  }

  await clearLegacyLocationActivities(locationId);
  await clearLegacyCollections();

  const [location] = await listFirestoreActivityHierarchy(locationId);
  if (!location) {
    throw new Error("Failed to reload saved activities.");
  }
  return location;
};

export const createFirestoreActivity = async (): Promise<ActivityRecord> => {
  throw new Error("Legacy single-activity creation has been removed. Use the Activities hierarchy editor.");
};

export const createFirestoreCombo = async (): Promise<ActivityRecord> => {
  throw new Error("Legacy combo creation has been removed. Use hierarchical game variants instead.");
};

export const updateFirestoreActivity = async (): Promise<ActivityRecord> => {
  throw new Error("Legacy single-activity editing has been removed. Save changes from the Activities hierarchy editor.");
};

export const removeFirestoreActivity = async (token: string, activityId: string): Promise<void> => {
  const firestore = getFirestore();
  if (!firestore) {
    throw new Error("Firestore activities is not configured.");
  }

  const user = await getFirestoreSessionUser(token);
  if (!isPrivilegedRole(user.role)) {
    throw new Error("Only Owner or Admin can delete activities.");
  }

  const identity = parseActivityId(activityId);
  if (!identity) {
    throw new Error("Unknown activity id.");
  }

  const variantRef = getVariantRef(identity.locationId, identity.gameId, identity.subGameId, identity.variantId);
  if (!variantRef) {
    throw new Error("Firestore activities is not configured.");
  }
  await deleteDoc(variantRef);
};

export const getFirestoreActivityById = async (activityId: string): Promise<Record<string, unknown> | null> => {
  const identity = parseActivityId(activityId);
  if (!identity) {
    return null;
  }

  const [location] = await listFirestoreActivityHierarchy(identity.locationId);
  const game = location?.games.find((entry) => entry.id === identity.gameId);
  const subGame = game?.subGames.find((entry) => entry.id === identity.subGameId);
  const variant = subGame?.variants.find((entry) => entry.id === identity.variantId);

  if (!location || !game || !subGame || !variant) {
    return null;
  }

  const record = toVariantRecord(
    {
      id: variant.id,
      label: variant.label,
      price: variant.price,
      durationMinutes: variant.durationMinutes,
      laps: variant.laps,
      active: variant.active,
      metadata: variant.metadata,
      createdAt: variant.createdAt,
      updatedAt: variant.updatedAt
    },
    location.id,
    game,
    subGame
  );

  return {
    id: record.id,
    name: record.name,
    label: variant.label,
    price: variant.price,
    durationMinutes: variant.durationMinutes,
    laps: variant.laps,
    active: variant.active,
    status: record.status,
    gameId: game.id,
    gameName: game.name,
    subGameId: subGame.id,
    subGameName: subGame.name,
    imageUrl: game.imageUrl,
    hierarchyPath: record.hierarchyPath,
    bookingMeta: variant.metadata,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
};
