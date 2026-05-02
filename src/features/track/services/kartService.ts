import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  addDoc,
  orderBy
} from "firebase/firestore";
import { initializeFirestore } from "../../../lib/firebase";
import { ensureFirebaseAuthForStorage } from "../../../lib/firebase-auth";
import { uploadPipelineFile } from "../../../lib/firebase-storage";
import { SCANNER_LOCATION_DOC_IDS, ScannerLocation } from "../scanner/types/scanner.types";

export type KartStatus = "available" | "under_repair";
export type KartCondition = "good" | "damaged";
export type KartEngineStatus = "working" | "engine_fail";

export interface KartRecord {
  id: string;
  kartNumber: string;
  location: ScannerLocation;
  status: KartStatus;
  condition: KartCondition;
  engineStatus: KartEngineStatus;
  lastDeepCleanDate?: string;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KartDeepCleanLogRecord {
  id: string;
  kartId: string;
  kartNumber: string;
  location: ScannerLocation;
  cleanedBy: string;
  cleanedByUid: string;
  cleanedDate: string;
  cleanedAt?: { toDate: () => Date } | null;
  photoUrl: string;
  photoUrls?: string[];
}

export type KartPhotoType = "shift_start" | "deep_clean";

export interface KartPhotoRecord {
  id: string;
  kartId: string;
  kartNumber: string;
  location: ScannerLocation;
  photoType: KartPhotoType;
  photoUrl: string;
  uploadedBy: string;
  uploadedByUid: string;
  createdAt?: { toDate: () => Date } | null;
}

export interface SaveKartInput {
  id?: string;
  kartNumber: string;
  location: ScannerLocation;
  status: KartStatus;
  condition: KartCondition;
  engineStatus: KartEngineStatus;
  userId: string;
}

export interface KartDeepCleanInput {
  kart: KartRecord;
  location: ScannerLocation;
  cleanedBy: string;
  cleanedByUid: string;
  photos: File[];
}

export interface SaveKartPhotoInput {
  kartId: string;
  kartNumber: string;
  location: ScannerLocation;
  photoType: KartPhotoType;
  photoUrl: string;
  uploadedBy: string;
  uploadedByUid: string;
}

export interface DeepCleanAssignment {
  id: string;
  kartId: string;
  kartNumber: string;
  location: ScannerLocation;
  assignedAt?: { toDate: () => Date } | null;
  cleaned: boolean;
  cleanedBy?: string;
  cleanedAt?: { toDate: () => Date } | null;
  images?: string[];
}

const KARTS_SUBCOLLECTION = "karts";
const KART_DEEP_CLEAN_SUBCOLLECTION = "kartDeepCleanLogs";
const KART_PHOTOS_SUBCOLLECTION = "kartPhotos";
const DEEP_CLEAN_ASSIGNMENTS = "deepCleanAssignments";
const STORAGE_KEY = "scanner-location";

const normalizeRole = (role: string): string =>
  String(role ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

const toSafePathPart = (value: string, fallback: string): string => {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || fallback;
};

const getExtension = (file: File): string => {
  const byName = file.name.toLowerCase().match(/\.[a-z0-9]+$/);
  if (byName) {
    return byName[0];
  }
  if (file.type === "image/png") {
    return ".png";
  }
  if (file.type === "image/webp") {
    return ".webp";
  }
  return ".jpg";
};

const toDateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const mapLocation = (value: string | null): ScannerLocation | "" => {
  if (value === "Visakhapatnam" || value === "Kakinada" || value === "Rajahmundry") {
    return value;
  }
  return "";
};

const getKartDocId = (location: ScannerLocation, kartNumber: string): string =>
  `${SCANNER_LOCATION_DOC_IDS[location]}-${toSafePathPart(kartNumber, "kart")}`;

export const loadSelectedKartLocation = (): ScannerLocation | "" => mapLocation(localStorage.getItem(STORAGE_KEY));

export const persistSelectedKartLocation = (location: ScannerLocation): void => {
  localStorage.setItem(STORAGE_KEY, location);
};

export const isKartManagerRole = (role: string): boolean => {
  const normalized = normalizeRole(role);
  return ["owner", "admin", "track_marshall", "trackmarshall"].includes(normalized);
};

export const subscribeKartsByLocation = (
  location: ScannerLocation,
  onData: (records: KartRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe => {
  const db = initializeFirestore();
  if (!db) {
    onData([]);
    return () => undefined;
  }

  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const kartQuery = query(collection(db, "locations", locationId, KARTS_SUBCOLLECTION));
  return onSnapshot(
    kartQuery,
    (snapshot) => {
      const records = snapshot.docs
        .map(
          (item): KartRecord => ({
            id: item.id,
            ...(item.data() as Omit<KartRecord, "id">)
          })
        )
        .sort((left, right) => left.kartNumber.localeCompare(right.kartNumber, undefined, { numeric: true }));
      onData(records);
    },
    (reason) => onError?.(reason as Error)
  );
};

export const subscribeDailyDeepCleanByLocation = (
  location: ScannerLocation,
  onData: (record: KartDeepCleanLogRecord | null) => void,
  onError?: (error: Error) => void
): Unsubscribe => {
  const db = initializeFirestore();
  if (!db) {
    onData(null);
    return () => undefined;
  }

  const today = toDateString(new Date());
  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const dailyQuery = query(
    collection(db, "locations", locationId, KART_DEEP_CLEAN_SUBCOLLECTION),
    where("cleanedDate", "==", today)
  );

  return onSnapshot(
    dailyQuery,
    (snapshot) => {
      const first = snapshot.docs[0];
      if (!first) {
        onData(null);
        return;
      }

      onData({
        id: first.id,
        ...(first.data() as Omit<KartDeepCleanLogRecord, "id">)
      });
    },
    (reason) => onError?.(reason as Error)
  );
};

export const saveKart = async ({ id, kartNumber, location, status, condition, engineStatus, userId }: SaveKartInput): Promise<string> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) {
    throw new Error("Firestore not available.");
  }

  const normalizedKartNumber = kartNumber.trim().toUpperCase();
  if (!normalizedKartNumber) {
    throw new Error("Kart number is required.");
  }

  const docId = id ?? getKartDocId(location, normalizedKartNumber);
  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const now = serverTimestamp();

  await setDoc(
    doc(db, "locations", locationId, KARTS_SUBCOLLECTION, docId),
    {
      kartNumber: normalizedKartNumber,
      location,
      status,
      condition,
      engineStatus,
      updatedAt: now,
      ...(id
        ? {}
        : {
            createdBy: userId,
            createdAt: now
          })
    },
    { merge: true }
  );

  return docId;
};

export const performKartDeepClean = async ({
  kart,
  location,
  cleanedBy,
  cleanedByUid,
  photos
}: KartDeepCleanInput): Promise<void> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) {
    throw new Error("Firestore not available.");
  }

  const today = toDateString(new Date());
  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const existingLogs = await getDocs(
    query(collection(db, "locations", locationId, KART_DEEP_CLEAN_SUBCOLLECTION), where("cleanedDate", "==", today))
  );
  if (!existingLogs.empty) {
    throw new Error("Today's deep clean already completed.");
  }

  if (photos.length < 1 || photos.length > 2) {
    throw new Error("Upload minimum 1 and maximum 2 images.");
  }

  const uploadedUrls: string[] = [];
  for (let index = 0; index < photos.length; index += 1) {
    const photo = photos[index];
    const extension = getExtension(photo);
    const suffix = photos.length > 1 ? `-${index + 1}` : "";
    const storagePath = `kart-deep-clean/${SCANNER_LOCATION_DOC_IDS[location]}/${today}/${toSafePathPart(kart.kartNumber, "kart")}${suffix}${extension}`;
    const uploaded = await uploadPipelineFile(storagePath, photo, "images");
    uploadedUrls.push(uploaded.downloadUrl);
  }

  const deepCleanDocId = `${SCANNER_LOCATION_DOC_IDS[location]}-${today}`;
  await setDoc(doc(db, "locations", locationId, KART_DEEP_CLEAN_SUBCOLLECTION, deepCleanDocId), {
    kartId: kart.id,
    kartNumber: kart.kartNumber,
    location,
    cleanedBy,
    cleanedByUid,
    cleanedDate: today,
    cleanedAt: serverTimestamp(),
    photoUrl: uploadedUrls[0],
    photoUrls: uploadedUrls
  });

  await Promise.all(
    uploadedUrls.map((url) =>
      saveKartPhotoRecord({
        kartId: kart.id,
        kartNumber: kart.kartNumber,
        location,
        photoType: "deep_clean",
        photoUrl: url,
        uploadedBy: cleanedBy,
        uploadedByUid: cleanedByUid
      })
    )
  );

  await updateDoc(doc(db, "locations", locationId, KARTS_SUBCOLLECTION, kart.id), {
    lastDeepCleanDate: today,
    updatedAt: serverTimestamp()
  });

  // Mark today's assignment as completed
  const assignmentRef = doc(db, "locations", locationId, DEEP_CLEAN_ASSIGNMENTS, today);
  const assignmentSnap = await getDoc(assignmentRef);
  if (assignmentSnap.exists()) {
    await updateDoc(assignmentRef, {
      cleaned: true,
      cleanedBy,
      cleanedAt: serverTimestamp(),
      images: uploadedUrls
    });
  }
};

export const subscribeDeepCleanHistoryByLocation = (
  location: ScannerLocation,
  onData: (records: KartDeepCleanLogRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe => {
  const db = initializeFirestore();
  if (!db) {
    onData([]);
    return () => undefined;
  }

  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const historyQuery = query(collection(db, "locations", locationId, KART_DEEP_CLEAN_SUBCOLLECTION), orderBy("cleanedAt", "desc"));

  return onSnapshot(
    historyQuery,
    (snapshot) => {
      const records = snapshot.docs.map((item) => ({
        id: item.id,
        ...(item.data() as Omit<KartDeepCleanLogRecord, "id">)
      }));
      onData(records);
    },
    (reason) => onError?.(reason as Error)
  );
};

export const saveKartPhotoRecord = async ({
  kartId,
  kartNumber,
  location,
  photoType,
  photoUrl,
  uploadedBy,
  uploadedByUid
}: SaveKartPhotoInput): Promise<void> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) {
    throw new Error("Firestore not available.");
  }

  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  await addDoc(collection(db, "locations", locationId, KART_PHOTOS_SUBCOLLECTION), {
    kartId,
    kartNumber,
    location,
    photoType,
    photoUrl,
    uploadedBy,
    uploadedByUid,
    createdAt: serverTimestamp()
  });
};

export const subscribeKartPhotoHistory = (
  location: ScannerLocation,
  kartId: string,
  onData: (records: KartPhotoRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe => {
  const db = initializeFirestore();
  if (!db) {
    onData([]);
    return () => undefined;
  }

  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const historyQuery = query(
    collection(db, "locations", locationId, KART_PHOTOS_SUBCOLLECTION),
    where("kartId", "==", kartId),
    orderBy("createdAt", "desc")
  );

  return onSnapshot(
    historyQuery,
    (snapshot) => {
      const records = snapshot.docs.map((item) => ({
        id: item.id,
        ...(item.data() as Omit<KartPhotoRecord, "id">)
      }));
      onData(records);
    },
    (reason) => onError?.(reason as Error)
  );
};

/**
 * Returns (or creates) today's deep-clean assignment for a location.
 * The kart is auto-selected: least-recently deep-cleaned eligible kart
 * (condition good, engine working, not under repair). Returns null when
 * no eligible kart exists.
 */
export const getOrCreateDailyAssignment = async (
  location: ScannerLocation,
  eligibleKarts: KartRecord[]
): Promise<DeepCleanAssignment | null> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) throw new Error("Firestore not available.");

  const today = toDateString(new Date());
  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const assignmentRef = doc(db, "locations", locationId, DEEP_CLEAN_ASSIGNMENTS, today);

  const existing = await getDoc(assignmentRef);
  if (existing.exists()) {
    return { id: existing.id, ...(existing.data() as Omit<DeepCleanAssignment, "id">) };
  }

  const candidates = eligibleKarts
    .filter((k) => k.condition === "good" && k.engineStatus === "working" && k.status === "available")
    .sort((a, b) => {
      if (!a.lastDeepCleanDate && !b.lastDeepCleanDate) return 0;
      if (!a.lastDeepCleanDate) return -1;
      if (!b.lastDeepCleanDate) return 1;
      return a.lastDeepCleanDate.localeCompare(b.lastDeepCleanDate);
    });

  if (candidates.length === 0) return null;

  const kart = candidates[0];
  const data = {
    kartId: kart.id,
    kartNumber: kart.kartNumber,
    location,
    assignedAt: serverTimestamp(),
    cleaned: false
  };

  await setDoc(assignmentRef, data);
  return { id: today, kartId: kart.id, kartNumber: kart.kartNumber, location, assignedAt: null, cleaned: false };
};

export const subscribeDailyAssignment = (
  location: ScannerLocation,
  onData: (assignment: DeepCleanAssignment | null) => void,
  onError?: (error: Error) => void
): Unsubscribe => {
  const db = initializeFirestore();
  if (!db) {
    onData(null);
    return () => undefined;
  }

  const today = toDateString(new Date());
  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  const assignmentRef = doc(db, "locations", locationId, DEEP_CLEAN_ASSIGNMENTS, today);

  return onSnapshot(
    assignmentRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData({ id: snapshot.id, ...(snapshot.data() as Omit<DeepCleanAssignment, "id">) });
    },
    (err) => onError?.(err as Error)
  );
};

export const deleteKart = async (location: ScannerLocation, kartId: string): Promise<void> => {
  await ensureFirebaseAuthForStorage();

  const db = initializeFirestore();
  if (!db) {
    throw new Error("Firestore not available.");
  }

  const locationId = SCANNER_LOCATION_DOC_IDS[location];
  await deleteDoc(doc(db, "locations", locationId, KARTS_SUBCOLLECTION, kartId));
};
