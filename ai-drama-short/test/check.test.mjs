// ai-drama-short の台本検査・安全領域・縦型の判定（無課金・通信なし）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aiDramaShort } from "../scripts/lib/engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHARED = path.join(HERE, "..", "_shared");
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const { checkDrama, combinedSafeArea, isNineSixteen, PLATFORMS, VERTICAL_VISUALS } = aiDramaShort;

/** The example with its series merged in (as the CLI reads it). */
function example() {
  const d = readJson(path.join(SHARED, "drama.example.json"));
  const s = readJson(path.join(SHARED, "series", d.series.id, "series.json"));
  return { ...d, characters: s.characters, speakers: s.speakers, voiceTracks: s.voiceTracks, generationStyle: s.generationStyle };
}
const problemsOf = (d) => checkDrama(d, {}).problems.join("\n");

test("example: the shipped vertical example passes", () => {
  const r = checkDrama(example(), {});
  assert.deepEqual(r.problems, []);
});

test("size: 9:16 1080x1920 only; landscape 16:9 is refused with its own message; fps 30", () => {
  const d = example();
  d.video = { width: 1920, height: 1080, fps: 30 };
  assert.match(problemsOf(d), /video must be 1080x1920 \(ai-drama-short is vertical 9:16 only\)/);
  d.video = { width: 720, height: 1280, fps: 30 };
  assert.match(problemsOf(d), /video must be 1080x1920/);
  d.video = { width: 1080, height: 1920, fps: 24 };
  assert.match(problemsOf(d), /video\.fps must be 30/);
});

test("vertical fields: role / framing / series / platforms / safeArea are checked", () => {
  const d = example();
  d.shots[0].role = "intro";
  d.shots[1].framing = "extreme";
  d.series = { id: "Bad Id", episode: 0 };
  d.platforms = ["youtube-shorts", "vine"];
  d.safeArea = { top: 100, bottom: -1, left: 0, right: 0 };
  const p = problemsOf(d);
  assert.match(p, /S01: role must be one of hook, build/);
  assert.match(p, /S02: framing must be one of close-up/);
  assert.match(p, /series\.id must be kebab-case/);
  assert.match(p, /series\.episode must be a whole number/);
  assert.match(p, /unknown platform vine/);
  assert.match(p, /safeArea\.bottom must be a whole number/);
  const big = example();
  big.safeArea = { top: 900, bottom: 900, left: 0, right: 0 };
  assert.match(problemsOf(big), /too little room/);
});

test("vertical fields: role / framing are known shot keys (no warning); a start image must stay inside assets/", () => {
  const d = example();
  assert.ok(!checkDrama(d, {}).warnings.some((w) => /unknown key (role|framing)/.test(w)));
  d.shots[1].generate = { model: "mock-i2v", image: "../outside.png" };
  assert.match(problemsOf(d), /generate\.image must be a path inside assets/);
});

test("hook: a first shot that is neither a hook nor a line gets a warning", () => {
  const d = example();
  delete d.shots[0].role;
  assert.ok(checkDrama(d, {}).warnings.some((w) => /first 0-2 s/.test(w)));
});

test("safe areas: every platform has four sides; 'all' takes the largest of each side; drama.json safeArea wins", () => {
  const safe = readJson(path.join(SHARED, "safe-areas.json"));
  for (const p of PLATFORMS) {
    const a = safe.platforms[p];
    for (const k of ["top", "bottom", "left", "right"]) assert.ok(Number.isInteger(a[k]) && a[k] >= 0, `${p}.${k}`);
    assert.ok(["provisional", "official-ads-guideline"].includes(a.status), p);
    assert.ok(a.sources.length > 0, p);
  }
  // Meta's ads guide: top 14 %, bottom 35 %, sides 6 % of 1080x1920
  assert.deepEqual([safe.platforms["instagram-reels"].top, safe.platforms["instagram-reels"].bottom, safe.platforms["instagram-reels"].left], [269, 672, 65]);
  const all = combinedSafeArea(safe, {});
  for (const k of ["top", "bottom", "left", "right"]) assert.equal(all[k], Math.max(...PLATFORMS.map((p) => safe.platforms[p][k])), k);
  const yt = combinedSafeArea(safe, { platforms: ["youtube-shorts"] });
  assert.equal(yt.right, safe.platforms["youtube-shorts"].right);
  const own = combinedSafeArea(safe, { safeArea: { top: 1, bottom: 2, left: 3, right: 4 } });
  assert.deepEqual([own.top, own.bottom, own.left, own.right], [1, 2, 3, 4]);
});

test("9:16: 1080x1920 / 720x1280 / 576x1024 are vertical; 1920x1080, 1080x1080 and 1080x1350 are not", () => {
  for (const [w, h] of [[1080, 1920], [720, 1280], [576, 1024], [721, 1280]]) assert.ok(isNineSixteen(w, h), `${w}x${h}`);
  for (const [w, h] of [[1920, 1080], [1080, 1080], [1080, 1350], [0, 0]]) assert.ok(!isNineSixteen(w, h), `${w}x${h}`);
});

// paid models the user enabled after a vertical test (2026-12-17: Kling 3.0 Standard i2v and Kling LipSync)
const USER_ENABLED = ["fal-kling-v3-std-i2v", "fal-kling-lipsync"];

test("models: every paid model declares its capabilities; disabled until a vertical test is approved; no fixed landscape ratio", () => {
  const m = readJson(path.join(SHARED, "models.json")).models;
  for (const [key, e] of Object.entries(m)) {
    assert.ok(e.capabilities && Array.isArray(e.capabilities.aspectRatios), key);
    if (e.fixed?.aspect_ratio !== undefined) assert.equal(e.fixed.aspect_ratio, "9:16", key);
    // a paid model stays disabled until the user approves a vertical test; the ones the user enabled are listed here
    if (e.provider !== "mock" && !USER_ENABLED.includes(key)) assert.equal(e.enabled, false, `${key}: paid models stay disabled until the user approves a vertical test`);
  }
  for (const key of USER_ENABLED) {
    assert.equal(m[key].enabled, true, `${key}: the user enabled it (2026-12-17); a change must update USER_ENABLED too`);
    assert.ok(m[key].capabilities.aspectRatios.includes("9:16"), `${key}: an enabled model must declare 9:16`);
  }
  assert.equal(m["mock-i2v-720"].size, "720x1280");
});

test("app: the vertical app knows every visual the CLI accepts; the composition is 1080x1920", () => {
  const app = fs.readFileSync(path.join(HERE, "..", "app", "src", "DramaShort.tsx"), "utf8");
  for (const v of VERTICAL_VISUALS) assert.ok(app.includes(`case "${v}"`), v);
  const root = fs.readFileSync(path.join(HERE, "..", "app", "src", "Root.tsx"), "utf8");
  assert.match(root, /id="DramaShort"/);
  assert.match(root, /width=\{1080\}\s+height=\{1920\}/);
});
