// The only way ai-drama-short reaches the shared engine (../../../../remotion, or REMOTION_ROOT). Nothing in
// ai-drama-short installs Remotion: the Remotion packages and the headless Chrome are the ones in the shared remotion
// (docs/video-platform-architecture.md, ch. 13).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const AI_DRAMA_SHORT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const REMOTION_ROOT = path.resolve(process.env.REMOTION_ROOT ?? path.join(AI_DRAMA_SHORT_ROOT, "..", "..", "remotion"));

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

// The ai-drama-short commands (new / check / voices / render / safe-preview / series-sync / import-image / generate).
export const aiDramaShort = await load("src/video-types/ai-drama-short/cli.mjs");
// Used by the tests only (mock generation, the guard, the project budget).
export const loadGeneration = () => load("src/core/generation/index.mjs");
export const loadBudget = () => load("src/core/drama/budget.mjs");
