import { ActivityCatalogRecord, ActivityRecord, BranchLocationKey } from "./types";
import { listFirestoreActivities } from "./activities-firestore";

const LOCATION_ALIASES: Record<string, BranchLocationKey> = {
  vizag: "0",
  visakhapatnam: "0",
  kakinada: "1",
  rajahmundry: "2",
  guntur: "3",
  vijayawada: "4",
  srikakulam: "0"
};

const normalizeBranchKey = (key: string): BranchLocationKey => {
  if (/^\d+$/.test(key)) return key;
  return LOCATION_ALIASES[key.toLowerCase()] ?? key;
};

const buildCatalogRecord = (activityId: string, locationKey: BranchLocationKey, activity: ActivityRecord): ActivityCatalogRecord => {
  const durationMinutes = Math.max(0, Math.round(Number(activity.durationMinutes ?? 0) || 0));
  const price = Math.max(0, Number(activity.price ?? 0) || 0);
  const status = String(activity.status ?? "Active") === "Inactive" ? "Inactive" : "Active";
  const gameName = String(activity.gameName ?? activity.activityName ?? activity.type ?? "Game");
  const subGameName = String(activity.subGameName ?? activity.subTypeName ?? "Sub Game");
  const variantLabel = String(activity.variantLabel ?? activity.variantName ?? activity.name ?? "Variant");
  const bookingName = String(activity.bookingName ?? [gameName, subGameName, variantLabel].filter(Boolean).join(" • "));

  return {
    id: activityId,
    name: variantLabel,
    bookingName,
    description: undefined,
    category: gameName,
    subcategory: subGameName,
    branchPrices: {
      [locationKey]: price
    },
    locationKeys: [locationKey],
    durationMinutes,
    status,
    active: status === "Active",
    badges: durationMinutes > 0 ? [`${durationMinutes} min`] : undefined,
    sortOrder: 0,
    image: typeof activity.imageUrl === "string" ? activity.imageUrl : undefined,
    imageUrl: typeof activity.imageUrl === "string" ? activity.imageUrl : undefined,
    locationName: typeof activity.locationName === "string" ? activity.locationName : undefined,
    gameId: typeof activity.gameId === "string" ? activity.gameId : undefined,
    gameName,
    subGameId: typeof activity.subGameId === "string" ? activity.subGameId : undefined,
    subGameName,
    variantId: typeof activity.variantId === "string" ? activity.variantId : undefined,
    variantLabel,
    laps: typeof activity.laps === "number" ? activity.laps : undefined,
    vendorId: typeof activity.vendorId === "string" && activity.vendorId ? activity.vendorId : undefined,
    createdAt: String(activity.createdAt ?? new Date().toISOString()),
    updatedAt: String(activity.updatedAt ?? activity.createdAt ?? new Date().toISOString())
  };
};

export const isFirestoreActivityCatalogActive = (): boolean => true;

export const listFirestoreActivityCatalog = async (): Promise<ActivityCatalogRecord[]> => {
  const activitiesByLocation = await listFirestoreActivities();
  return Object.entries(activitiesByLocation)
    .flatMap(([locationKey, records]) => {
      const branchKey = normalizeBranchKey(locationKey);
      return records.map((record) => buildCatalogRecord(record.id, branchKey, record));
    })
    .sort((left, right) => {
      const gameCompare = String(left.gameName ?? "").localeCompare(String(right.gameName ?? ""));
      if (gameCompare !== 0) {
        return gameCompare;
      }
      const subGameCompare = String(left.subGameName ?? "").localeCompare(String(right.subGameName ?? ""));
      if (subGameCompare !== 0) {
        return subGameCompare;
      }
      return left.name.localeCompare(right.name);
    });
};

export const listBranchActivityCatalog = async (locationKey?: BranchLocationKey): Promise<ActivityCatalogRecord[]> => {
  const rows = await listFirestoreActivityCatalog();
  if (!locationKey) {
    return rows;
  }
  return rows.filter((item) => item.locationKeys.includes(locationKey));
};
