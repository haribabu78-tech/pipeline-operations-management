import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const appRoot = resolve(__dirname, "..");
const distDir = resolve(appRoot, "dist");

const assetsToCopy = [
  {
    from: resolve(appRoot, "deploy", ".htaccess"),
    to: resolve(distDir, ".htaccess")
  },
  {
    from: resolve(appRoot, "superfone-webhook.php"),
    to: resolve(distDir, "superfone-webhook.php")
  },
  {
    from: resolve(appRoot, "superfone-backfill.php"),
    to: resolve(distDir, "superfone-backfill.php")
  },
  {
    from: resolve(appRoot, "google-cloud.php"),
    to: resolve(distDir, "google-cloud.php")
  },
  {
    from: resolve(appRoot, "google-drive-proxy.php"),
    to: resolve(distDir, "google-drive-proxy.php")
  },
  {
    from: resolve(appRoot, "superfone-config.example.php"),
    to: resolve(distDir, "superfone-config.example.php")
  }
];

const optionalAssetsToCopy = [
  {
    from: resolve(appRoot, "superfone-config.php"),
    to: resolve(distDir, "superfone-config.php")
  },
  {
    from: resolve(appRoot, "service-account.json"),
    to: resolve(distDir, "service-account.json")
  }
];

const interaktImageCandidates = [
  {
    from: resolve(appRoot, "interakt-helicopter.jpg"),
    to: resolve(distDir, "interakt-helicopter.jpg")
  },
  {
    from: resolve(appRoot, "deploy", "interakt-helicopter.jpg"),
    to: resolve(distDir, "interakt-helicopter.jpg")
  }
];

mkdirSync(distDir, { recursive: true });

for (const asset of assetsToCopy) {
  if (!existsSync(asset.from)) {
    throw new Error(`Required deploy file is missing: ${asset.from}`);
  }
  copyFileSync(asset.from, asset.to);
}

for (const asset of optionalAssetsToCopy) {
  if (!existsSync(asset.from)) {
    continue;
  }
  copyFileSync(asset.from, asset.to);
}

let copiedInteraktImage = false;
for (const asset of interaktImageCandidates) {
  if (!existsSync(asset.from)) {
    continue;
  }
  copyFileSync(asset.from, asset.to);
  copiedInteraktImage = true;
  break;
}

if (!copiedInteraktImage) {
  console.warn(
    "Interakt header image was not copied. Add `interakt-helicopter.jpg` in project root or `deploy/`."
  );
}

console.log("Post-build deploy files copied to dist.");
