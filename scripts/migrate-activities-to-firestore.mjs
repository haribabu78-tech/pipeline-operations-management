import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp } from "firebase/app";
import { collection, doc, getDocs, writeBatch, getFirestore } from "firebase/firestore";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const DEFAULT_PROJECT_ID = "a-square-6720c";
const DEFAULT_MESSAGING_SENDER_ID = "1042048485512";
const DEFAULT_FIRESTORE_DATABASE_ID = "pipeline";
const DEFAULT_API_KEY = "AIzaSyD2oTrz2cxLn9w3TEhj1GKkzz0WSShVjCo";
const DEFAULT_APP_ID = "1:1042048485512:web:9a6d606470c29729aef73d";

const ACTIVITIES_COLLECTION = "Activities";
const BRANCH_IDS = [0, 1, 2];

const nowIso = () => new Date().toISOString();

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
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
};

const loadEnv = () => {
  parseEnvFile(path.join(repoRoot, ".env"));
  parseEnvFile(path.join(repoRoot, ".env.local"));
  parseEnvFile(path.join(repoRoot, ".env.production"));
};

const parseNumber = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
};

const parseBranchArray = (value, fallbackBranch) => {
  const fallback = [fallbackBranch];
  if (Array.isArray(value)) {
    const normalized = value
      .map((entry) => Number(entry))
      .filter((entry) => Number.isInteger(entry) && entry >= 0 && entry <= 2);
    return Array.from(new Set(normalized.length > 0 ? normalized : fallback));
  }
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  const normalized = raw
    .split(",")
    .map((entry) => Number(entry.trim()))
    .filter((entry) => Number.isInteger(entry) && entry >= 0 && entry <= 2);
  return Array.from(new Set(normalized.length > 0 ? normalized : fallback));
};

const toStatusLabel = (value) => {
  const text = String(value ?? "").trim().toLowerCase();
  return text === "0" || text === "active" || text === "1" ? "Active" : "Inactive";
};

const getActivitiesFromPayload = (payload, branch) => {
  if (!payload || typeof payload !== "object") return [];
  if (Array.isArray(payload.data)) return payload.data;
  if (payload.data && typeof payload.data === "object" && Array.isArray(payload.data[String(branch)])) {
    return payload.data[String(branch)];
  }
  if (Array.isArray(payload[String(branch)])) return payload[String(branch)];
  return [];
};

const buildWebsiteApiUrl = (branch) => {
  const websiteApiUrl = process.env.VITE_WEBSITE_API_URL || "https://asquaregokarting.com/Api/api.php";
  const websiteApiKey = process.env.VITE_WEBSITE_API_KEY || "asquare_key";
  const websiteApiPassword = process.env.VITE_WEBSITE_API_PASSWORD || "Asquare@012026";
  const url = new URL(websiteApiUrl);
  url.searchParams.set("key", websiteApiKey);
  url.searchParams.set("pswd", websiteApiPassword);
  url.searchParams.set("transac", "get_games_by_type_branch");
  url.searchParams.set("branch", String(branch));
  url.searchParams.set("branch_id", String(branch));
  return url.toString();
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

const mapToFirestoreDoc = (existing, item, fetchedBranch) => {
  const id = String(item.id ?? existing?.id ?? "").trim();
  if (!id) return existing;

  const fromItemBranches = parseBranchArray(item.branch, fetchedBranch);
  const mergedBranches = Array.from(new Set([...(existing?.branch ?? []), ...fromItemBranches])).sort((a, b) => a - b);
  const createdAt = existing?.createdAt || String(item.createddate || item.date || nowIso());
  const updatedAt = nowIso();

  const merged = {
    ...(existing ?? {}),
    ...item,
    id,
    branch: mergedBranches,
    branchPricing: {
      "0": parseNumber(item.price ?? existing?.branchPricing?.["0"]),
      "1": parseNumber(item.kkd_price ?? existing?.branchPricing?.["1"] ?? item.price),
      "2": parseNumber(item.rjy_price ?? existing?.branchPricing?.["2"] ?? item.price)
    },
    statusLabel: toStatusLabel(item.status ?? existing?.status),
    createdAt,
    updatedAt,
    migratedAt: updatedAt,
    source: "migration:get_games_by_type_branch"
  };

  return merged;
};

const writeBatches = async (activitiesCollection, docs) => {
  const chunkSize = 400;
  for (let index = 0; index < docs.length; index += chunkSize) {
    const chunk = docs.slice(index, index + chunkSize);
    const batch = writeBatch(activitiesCollection.firestore);
    for (const documentBody of chunk) {
      const ref = doc(activitiesCollection, String(documentBody.id));
      batch.set(ref, documentBody, { merge: true });
    }
    await batch.commit();
    console.info(`Committed batch ${Math.floor(index / chunkSize) + 1} (${chunk.length} docs).`);
  }
};

const main = async () => {
  loadEnv();

  const allById = new Map();
  for (const branch of BRANCH_IDS) {
    const requestUrl = buildWebsiteApiUrl(branch);
    const response = await fetch(requestUrl, { method: "GET" });
    if (!response.ok) {
      throw new Error(`Failed to fetch branch ${branch} activities: ${response.status}`);
    }
    const payload = await response.json();
    const activities = getActivitiesFromPayload(payload, branch);
    console.info(`Fetched ${activities.length} activities for branch ${branch}.`);

    for (const item of activities) {
      const id = String(item?.id ?? "").trim();
      if (!id) continue;
      const merged = mapToFirestoreDoc(allById.get(id), item, branch);
      if (merged) {
        allById.set(id, merged);
      }
    }
  }

  const docs = [...allById.values()];
  if (docs.length === 0) {
    console.info("No activities found to migrate.");
    return;
  }

  const { config, databaseId } = getFirebaseConfig();
  const app = initializeApp(config);
  const firestore = getFirestore(app, databaseId);
  const activitiesCollection = collection(firestore, ACTIVITIES_COLLECTION);

  await writeBatches(activitiesCollection, docs);

  const verify = await getDocs(activitiesCollection);
  console.info(`Migration completed. ${docs.length} activities upserted to "${ACTIVITIES_COLLECTION}".`);
  console.info(`Collection now has ${verify.size} documents.`);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
