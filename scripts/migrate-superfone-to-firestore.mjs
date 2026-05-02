import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp } from "firebase/app";
import { collection, doc, getFirestore, writeBatch } from "firebase/firestore";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const DEFAULT_PROJECT_ID = "a-square-6720c";
const DEFAULT_MESSAGING_SENDER_ID = "1042048485512";
const DEFAULT_FIRESTORE_DATABASE_ID = "pipeline";
const DEFAULT_API_KEY = "AIzaSyD2oTrz2cxLn9w3TEhj1GKkzz0WSShVjCo";
const DEFAULT_APP_ID = "1:1042048485512:web:9a6d606470c29729aef73d";
const SUPERFONE_COLLECTION = "superfoneEvents";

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

const nowIso = () => new Date().toISOString();
const toOptionalString = (value) => {
  const text = String(value ?? "").trim();
  return text ? text : undefined;
};
const toNumber = (value, fallback = 0) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
};
const hashString = (value) => {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
};
const buildDocId = (normalized, meta) => {
  const cdrId = toOptionalString(normalized.cdr_id);
  const cdrStart = toOptionalString(normalized.cdr_start);
  if (cdrId && cdrStart) {
    return `cdr-${cdrId}-${hashString(cdrStart)}`;
  }
  return `sf-${hashString(JSON.stringify({ normalized, meta }))}`;
};
const deriveBranchId = (normalized) => {
  const labels = Array.isArray(normalized.contact_labels)
    ? normalized.contact_labels.map((entry) => String(entry?.title ?? "").toLowerCase())
    : [];
  const blob = `${labels.join(" ")} ${String(normalized.contact_lead_group_name ?? "")} ${String(normalized.contact_lead_stage_name ?? "")}`.toLowerCase();
  if (blob.includes("rjy") || blob.includes("rajahmundry")) return "2";
  if (blob.includes("kkd") || blob.includes("kakinada")) return "1";
  if (blob.includes("vizag") || blob.includes("vskp") || blob.includes("visakhapatnam")) return "0";
  return "unknown";
};
const branchNameForId = (branchId) => {
  if (branchId === "0") return "Visakhapatnam";
  if (branchId === "1") return "Kakinada";
  if (branchId === "2") return "Rajahmundry";
  return "Unknown";
};
const deriveCallDirection = (callType) => {
  const normalized = String(callType ?? "").trim().toLowerCase();
  if (normalized.includes("out")) return "Outgoing";
  if (normalized.includes("in")) return "Incoming";
  return "Unknown";
};
const buildCustomerName = (normalized) => {
  const first = toOptionalString(normalized.contact_first_name);
  const last = toOptionalString(normalized.contact_last_name);
  return [first, last].filter(Boolean).join(" ").trim() || "Unknown";
};
const labelTitles = (labels) =>
  Array.isArray(labels)
    ? labels.map((entry) => String(entry?.title ?? "").trim()).filter(Boolean)
    : [];
const toEventPayload = (record) => {
  const normalized = record.normalized ?? {};
  const meta = record.meta ?? {};
  const branchId = deriveBranchId(normalized);
  return {
    id: buildDocId(normalized, meta),
    receivedAt: String(meta.received_at ?? normalized.cdr_start ?? nowIso()),
    event: String(normalized.event ?? ""),
    customerPhone: String(normalized.cdr_phone ?? ""),
    customerName: buildCustomerName(normalized),
    staffName: [normalized.staff_first_name, normalized.staff_last_name].filter(Boolean).join(" ").trim(),
    staffPhone: String(normalized.staff_phone ?? ""),
    callType: String(normalized.cdr_call_type ?? ""),
    disposition: String(normalized.cdr_disposition ?? ""),
    durationSec: toNumber(normalized.cdr_duration),
    ringingSec: toNumber(normalized.cdr_ringing_duration),
    source: String(normalized.contact_source ?? ""),
    labelTitles: labelTitles(normalized.contact_labels),
    branchId,
    branchName: branchNameForId(branchId),
    callDirection: deriveCallDirection(normalized.cdr_call_type),
    talkSeconds: toNumber(normalized.cdr_duration),
    meta,
    normalized,
    raw: record.raw ?? {}
  };
};

const main = async () => {
  loadEnv();

  const sourceDir = path.join(repoRoot, "dist", "superfone-data");
  const files = fs
    .readdirSync(sourceDir)
    .filter((file) => /^events-.*\.jsonl$/i.test(file))
    .sort();

  if (files.length === 0) {
    console.info("No Superfone JSONL files found.");
    return;
  }

  const deduped = new Map();
  for (const fileName of files) {
    const lines = fs.readFileSync(path.join(sourceDir, fileName), "utf8").split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      const decoded = JSON.parse(line);
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded) || !decoded.normalized) {
        continue;
      }
      const payload = toEventPayload(decoded);
      deduped.set(payload.id, payload);
    }
  }

  const { config, databaseId } = getFirebaseConfig();
  const app = initializeApp(config);
  const firestore = getFirestore(app, databaseId);
  const collectionRef = collection(firestore, SUPERFONE_COLLECTION);
  const rows = [...deduped.values()];
  const batchSize = 350;

  for (let index = 0; index < rows.length; index += batchSize) {
    const chunk = rows.slice(index, index + batchSize);
    const batch = writeBatch(firestore);
    for (const row of chunk) {
      batch.set(doc(collectionRef, row.id), row, { merge: true });
    }
    await batch.commit();
    console.info(`Committed Superfone batch ${Math.floor(index / batchSize) + 1} (${chunk.length} rows).`);
  }

  console.info(`Superfone migration completed. Imported ${rows.length} deduped events from ${files.length} JSONL files.`);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
