// The only way ai-drama reaches the shared engine (../../../../remotion, or REMOTION_ROOT). Nothing in ai-drama
// installs Remotion: the Remotion packages and the headless Chrome are the ones in the shared remotion
// (docs/video-platform-architecture.md, ch. 13).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const AI_DRAMA_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const REMOTION_ROOT = path.resolve(process.env.REMOTION_ROOT ?? path.join(AI_DRAMA_ROOT, "..", "..", "remotion"));

if (!fs.existsSync(path.join(REMOTION_ROOT, "src", "core"))) {
  throw new Error(`shared remotion not found: ${REMOTION_ROOT} (set REMOTION_ROOT)`);
}

// remotion/src is TypeScript/ESM without "type": "module"; hide only that warning.
const warningListeners = process.listeners("warning");
process.removeAllListeners("warning");
process.on("warning", (w) => {
  if (w.code !== "MODULE_TYPELESS_PACKAGE_JSON") for (const l of warningListeners) l(w);
});

const load = (rel) => import(pathToFileURL(path.join(REMOTION_ROOT, rel)).href);

// The ai-drama commands (new / check / voices / render / generate), used by scripts/ad.mjs.
export const aiDrama = await load("src/video-types/ai-drama/cli.mjs");
// Used by the tests only (mock generation, the guard).
export const loadGeneration = () => load("src/core/generation/index.mjs");
