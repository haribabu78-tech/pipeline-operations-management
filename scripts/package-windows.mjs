import { rmSync } from "node:fs";
import { resolve } from "node:path";
import packager from "@electron/packager";

const appRoot = process.cwd();
const outputDir = resolve(appRoot, "release", "windows");

rmSync(outputDir, { recursive: true, force: true });

await packager({
  dir: appRoot,
  name: "Pipeline",
  executableName: "Pipeline",
  platform: "win32",
  arch: "x64",
  out: outputDir,
  overwrite: true,
  prune: true,
  ignore: [
    /^\/\.agents($|\/)/,
    /^\/\.codex($|\/)/,
    /^\/android($|\/)/,
    /^\/deploy($|\/)/,
    /^\/dist($|\/)/,
    /^\/docs($|\/)/,
    /^\/ios($|\/)/,
    /^\/public($|\/)/,
    /^\/release($|\/)/,
    /^\/scripts($|\/)/,
    /^\/src($|\/)/
  ]
});

console.log(`Windows package written to ${outputDir}`);
