import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp } from "firebase/app";
import { collection, doc, getDocs, getFirestore, writeBatch } from "firebase/firestore";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const DEFAULT_PROJECT_ID = "a-square-6720c";
const DEFAULT_MESSAGING_SENDER_ID = "1042048485512";
const DEFAULT_FIRESTORE_DATABASE_ID = "pipeline";
const DEFAULT_API_KEY = "AIzaSyD2oTrz2cxLn9w3TEhj1GKkzz0WSShVjCo";
const DEFAULT_APP_ID = "1:1042048485512:web:9a6d606470c29729aef73d";

const parseEnvFile = (filePath) => {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim().replace(/^"(.*)"$/, "$1");
    if (!process.env[key]) process.env[key] = value;
  }
};

const loadEnv = () => {
  parseEnvFile(path.join(repoRoot, ".env"));
  parseEnvFile(path.join(repoRoot, ".env.local"));
  parseEnvFile(path.join(repoRoot, ".env.production"));
};

const getFirebaseConfig = () => {
  const projectId = (process.env.VITE_FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const config = {
    apiKey: (process.env.VITE_FIREBASE_API_KEY || DEFAULT_API_KEY).trim(),
    appId: (process.env.VITE_FIREBASE_APP_ID || DEFAULT_APP_ID).trim(),
    projectId,
    messagingSenderId: (process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || DEFAULT_MESSAGING_SENDER_ID).trim(),
    authDomain: (process.env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`).trim(),
    storageBucket: (process.env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`).trim()
  };
  const databaseId = (process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || DEFAULT_FIRESTORE_DATABASE_ID).trim() || "(default)";
  return { config, databaseId };
};

const normalizeCategory = (value) => {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized.includes("helicopter")) return "Helicopter";
  if (normalized.includes("virtual")) return "Virtual Reality";
  if (normalized.includes("indoor")) return "Indoor";
  if (normalized.includes("outdoor")) return "Outdoor";
  if (normalized.includes("combo")) return "Combos";
  return "Experiences";
};

const normalizeSubcategory = (name, type) => {
  const blob = `${name} ${type}`.toLowerCase();
  if (blob.includes("flower")) return "Flower Drops";
  if (blob.includes("package")) return "Packages";
  if (blob.includes("ride")) return "Rides";
  if (blob.includes("vr")) return "VR";
  return type || "General";
};

const main = async () => {
  loadEnv();

  const { config, databaseId } = getFirebaseConfig();
  const app = initializeApp(config);
  const firestore = getFirestore(app, databaseId);
  const activitiesSnapshot = await getDocs(collection(firestore, "Activities"));

  const catalogRows = activitiesSnapshot.docs.map((record, index) => {
    const data = record.data();
    const branchPricing = data.branchPricing && typeof data.branchPricing === "object" ? data.branchPricing : {};
    return {
      id: record.id,
      legacyActivityId: record.id,
      name: String(data.game_name ?? data.name ?? "Activity"),
      description: typeof data.description === "string" ? data.description : undefined,
      category: normalizeCategory(data.game_type),
      subcategory: normalizeSubcategory(String(data.game_name ?? data.name ?? ""), String(data.game_type ?? "")),
      branchPrices: {
        "0": Number(branchPricing["0"] ?? data.price ?? 0),
        "1": Number(branchPricing["1"] ?? data.kkd_price ?? data.price ?? 0),
        "2": Number(branchPricing["2"] ?? data.rjy_price ?? data.price ?? 0)
      },
      locationKeys: Array.isArray(data.branch) ? data.branch.map((entry) => String(entry)) : ["0"],
      durationMinutes: Number(data.durationMinutes ?? 15),
      status: data.statusLabel === "Inactive" ? "Inactive" : "Active",
      badges: data.isCombo ? ["Combo"] : [],
      sortOrder: index,
      isCombo: Boolean(data.isCombo),
      activityIds: Array.isArray(data.activityIds) ? data.activityIds.map((entry) => String(entry)) : undefined,
      image: typeof data.image === "string" ? data.image : undefined,
      createdAt: String(data.createdAt ?? new Date().toISOString()),
      updatedAt: new Date().toISOString()
    };
  });

  const batch = writeBatch(firestore);
  for (const row of catalogRows) {
    batch.set(doc(collection(firestore, "activityCatalog"), row.id), row, { merge: true });
  }
  await batch.commit();

  console.info(`Activity catalog migration completed. Upserted ${catalogRows.length} activity catalog records.`);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
