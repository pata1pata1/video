// Loaded with `node --import` into every CLI child of the tests: the real remotion/.env is never handed to the code.
// (core/projects looks up VIDEO_PROJECTS_ROOT there even when --projects-root is given; it gets an empty file.)
// Not a test file itself (no .test.mjs).
import fs from "node:fs";
import path from "node:path";

const REAL_ENV = path.resolve(process.env.ADS_TEST_REAL_ENV ?? "").toLowerCase();
const real = fs.readFileSync;
fs.readFileSync = function guarded(p, ...rest) {
  if (REAL_ENV && typeof p === "string" && path.resolve(p).toLowerCase() === REAL_ENV) return rest.length ? "" : Buffer.alloc(0);
  return real.call(fs, p, ...rest);
};
for (const n of Object.keys(process.env)) if (/KEY|TOKEN|SECRET/i.test(n)) delete process.env[n];
globalThis.fetch = (() => {
  const local = globalThis.fetch;
  // only the local VOICEVOX ENGINE (free, on this PC) may be reached; anything else fails
  return (url, ...rest) => (/^http:\/\/(127\.0\.0\.1|localhost):50021\//.test(String(url?.url ?? url)) ? local(url, ...rest) : Promise.reject(new Error("test isolation: no network")));
})();
