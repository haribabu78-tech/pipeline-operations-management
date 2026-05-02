import { FirebaseApp, FirebaseOptions, getApp, getApps, initializeApp } from "firebase/app";
import {
  Firestore,
  initializeFirestore as initFirestoreSDK,
  persistentLocalCache,
  persistentMultipleTabManager
} from "firebase/firestore";

const DEFAULT_PROJECT_ID = "a-square-6720c";
const DEFAULT_MESSAGING_SENDER_ID = "1042048485512";
const DEFAULT_FIRESTORE_DATABASE_ID = "pipeline";
const DEFAULT_API_KEY = "AIzaSyD2oTrz2cxLn9w3TEhj1GKkzz0WSShVjCo";
const DEFAULT_APP_ID = "1:1042048485512:web:9a6d606470c29729aef73d";

let firebaseApp: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;
let missingFirebaseEnv: string[] = [];

const isMissing = (value?: string): boolean => !value || value.trim() === "";

const buildFirebaseConfig = (): FirebaseOptions | null => {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY ?? DEFAULT_API_KEY).trim();
  const appId = (import.meta.env.VITE_FIREBASE_APP_ID ?? DEFAULT_APP_ID).trim();
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID ?? DEFAULT_PROJECT_ID).trim();
  const messagingSenderId = (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? DEFAULT_MESSAGING_SENDER_ID).trim();
  const authDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? `${projectId}.firebaseapp.com`).trim();
  const storageBucket = (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? `${projectId}.appspot.com`).trim();

  const missing: string[] = [];
  if (isMissing(apiKey)) missing.push("VITE_FIREBASE_API_KEY");
  if (isMissing(appId)) missing.push("VITE_FIREBASE_APP_ID");
  if (isMissing(projectId)) missing.push("VITE_FIREBASE_PROJECT_ID");
  if (isMissing(messagingSenderId)) missing.push("VITE_FIREBASE_MESSAGING_SENDER_ID");

  missingFirebaseEnv = missing;
  if (missing.length > 0) {
    return null;
  }

  return {
    apiKey,
    appId,
    projectId,
    messagingSenderId,
    authDomain,
    storageBucket
  };
};

const ensureFirebaseApp = (): FirebaseApp | null => {
  if (firebaseApp) {
    return firebaseApp;
  }

  const config = buildFirebaseConfig();
  if (!config) {
    return null;
  }

  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(config);
  return firebaseApp;
};

export const initializeFirebaseApp = (): FirebaseApp | null => ensureFirebaseApp();

export const initializeFirestore = (): Firestore | null => {
  if (firestoreDb) {
    return firestoreDb;
  }

  const app = ensureFirebaseApp();
  if (!app) {
    return null;
  }

  const databaseId = (import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ?? DEFAULT_FIRESTORE_DATABASE_ID).trim() || "(default)";
  firestoreDb = initFirestoreSDK(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  }, databaseId);
  return firestoreDb;
};

export const getMissingFirebaseEnv = (): string[] => {
  buildFirebaseConfig();
  return [...missingFirebaseEnv];
};

export const logFirebaseStartupStatus = (): void => {
  if (!import.meta.env.DEV) {
    return;
  }

  const database = initializeFirestore();
  if (database) {
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID ?? DEFAULT_PROJECT_ID;
    const databaseId = import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ?? DEFAULT_FIRESTORE_DATABASE_ID;
    console.info(`[Firebase] Firestore ready for project "${projectId}" (database "${databaseId}").`);
    return;
  }

  const missing = getMissingFirebaseEnv();
  if (missing.length > 0) {
    console.warn(
      `[Firebase] Firestore is not initialized. Missing env values: ${missing.join(", ")}. In dev mode, use .env or .env.local.`
    );
  }
};
