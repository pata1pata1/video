// 縦型の口合わせ（リップシンク、2026-12-17）。無課金・通信なし：
//  - API キーの環境変数を消し、本物の remotion/.env の中身は渡さない（読もうとしたら空のファイル）
//  - fetch を差し替え：このPCの VOICEVOX ENGINE（127.0.0.1:50021、無料）以外は失敗させて回数を数える（0 回であること）
//  - 有料モデルは一時フォルダの登録簿にだけ置き、見積もり・承認（ファイルの記録）まで。run --paid は呼ばない。生成は mock だけ
//  - 一時フォルダの projects root だけを使う
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TYPE = path.resolve(HERE, "..");
const REMOTION = path.resolve(process.env.REMOTION_ROOT ?? path.join(TYPE, "..", "..", "remotion"));
const REAL_ENV_FILE = path.join(REMOTION, ".env");

// ---- isolation (before the code under test is loaded)
for (const n of Object.keys(process.env)) if (/KEY|TOKEN|SECRET/i.test(n) || /^VIDEO_/.test(n) || n === "SBV2_HOME") delete process.env[n];
const realReadFileSync = fs.readFileSync;
fs.readFileSync = function guarded(p, ...rest) {
  if (typeof p === "string" && path.resolve(p).toLowerCase() === REAL_ENV_FILE.toLowerCase()) return rest.length ? "" : Buffer.alloc(0);
  return realReadFileSync.call(fs, p, ...rest);
};
let fetchCalls = 0;
const localFetch = globalThis.fetch;
globalThis.fetch = (url, ...rest) => {
  if (/^http:\/\/(127\.0\.0\.1|localhost):50021\//.test(String(url?.url ?? url))) return localFetch(url, ...rest);
  fetchCalls += 1;
  return Promise.reject(new Error("test isolation: no network"));
};

const { aiDramaShort } = await import("../scripts/lib/engine.mjs");
const voicevoxUp = await localFetch("http://127.0.0.1:50021/version").then((r) => r.ok).catch(() => false);

const roots = [];
test.after(() => {
  fs.readFileSync = realReadFileSync;
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});
const sha = (f) => crypto.createHash("sha256").update(realReadFileSync(f)).digest("hex");
const ffmpeg = (...args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
const makeVideo = (file, size, seconds) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ffmpeg("-f", "lavfi", "-i", `testsrc2=s=${size}:r=24`, "-t", String(seconds), "-c:v", "libx264", "-pix_fmt", "yuv420p", file);
};
const today = new Date().toISOString().slice(0, 10);
const PAID_LIPSYNC = {
  provider: "fal", model: "fal-ai/kling-video/lipsync/audio-to-video", kind: "lipsync", unit: "second", usdPerUnit: 0.014, unitStep: 5,
  priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: today, enabled: true,
  inputs: ["video", "audio"], fieldMap: { video: "video_url", audio: "audio_url" },
  inputLimits: { video: { minSeconds: 2, maxSeconds: 10, minSide: 720, maxSide: 1920 }, audio: { minSeconds: 2, maxSeconds: 60 } },
  capabilities: { aspectRatios: ["16:9", "9:16"], aspectRatioSource: "input-video" },
};

function makeRoot(models) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "ads-ls-"));
  roots.push(root);
  fs.mkdirSync(path.join(root, "ai-drama-short"));
  for (const d of ["app", "_shared"]) fs.cpSync(path.join(TYPE, d), path.join(root, "ai-drama-short", d), { recursive: true });
  const f = path.join(root, "ai-drama-short", "_shared", "models.json");
  const c = JSON.parse(realReadFileSync(f, "utf8"));
  // the "disabled model is refused" checks below switch the real lip-sync model off in this temporary copy, so they
  // do not depend on the shipped catalog (fal-kling-lipsync was enabled there by the user on 2026-12-17)
  c.models["fal-kling-lipsync"].enabled = false;
  if (models) Object.assign(c.models, models);
  fs.writeFileSync(f, JSON.stringify(c, null, 2));
  return root;
}
async function cli(root, ...args) {
  const out = [];
  const [log, err, warn] = [console.log, console.error, console.warn];
  console.log = (...a) => out.push(a.join(" "));
  console.error = (...a) => out.push(a.join(" "));
  console.warn = (...a) => out.push(a.join(" "));
  try {
    return { code: await aiDramaShort.runAiDramaShortCli([...args, `--projects-root=${root}`]), out: out.join("\n") };
  } catch (e) {
    return { code: 1, out: `${out.join("\n")}\n${e.message}` };
  } finally {
    Object.assign(console, { log, error: err, warn });
  }
}
const editDrama = (proj, fn) => {
  const f = path.join(proj, "input", "drama.json");
  const d = JSON.parse(realReadFileSync(f, "utf8"));
  fn(d);
  fs.writeFileSync(f, JSON.stringify(d, null, 2));
};
const newestPlan = (proj) => {
  const dir = path.join(proj, "input", "generation");
  return path.join(dir, fs.readdirSync(dir).filter((n) => /^plan-.*\.json$/.test(n) && !n.includes("-blocked")).sort().at(-1));
};

test("lip sync (vertical): a 720x1280 take -> mock lip sync -> adopted, scaled once to 1080x1920, played at normal speed; a landscape take is refused", { skip: !voicevoxUp && "VOICEVOX ENGINE is not running" }, async () => {
  const root = makeRoot();
  const P = "--project=ls";
  let r = await cli(root, "new", P);
  assert.equal(r.code, 0, r.out);
  const proj = path.join(root, "ai-drama-short", "ls");
  const take = path.join(proj, "assets", "clips", "S02-take1.mp4");
  makeVideo(take, "720x1280", 6);
  makeVideo(path.join(proj, "assets", "clips", "S02-wide.mp4"), "1280x720", 6);
  const takeSha = sha(take);
  editDrama(proj, (d) => {
    d.shots[1].clip = "clips/S02-take1.mp4";
    d.shots[1].lipSync = { model: "fal-kling-lipsync" };
    d.shots[1].post = 1.2;
  });
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // the real model: disabled in the catalog -> blocked (nothing can be approved)
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync");
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /fal-kling-lipsync is disabled/);
  // a landscape source take is never lip-synced for a vertical drama (never cropped)
  editDrama(proj, (d) => (d.shots[1].lipSync.video = "clips/S02-wide.mp4"));
  assert.equal((await cli(root, "voices", P)).code, 0);
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--mock");
  assert.equal(r.code, 1);
  assert.match(r.out, /1280x720, not 1080x1920's shape/);
  editDrama(proj, (d) => delete d.shots[1].lipSync.video);
  assert.equal((await cli(root, "voices", P)).code, 0);
  // the free mock: estimate -> approve -> run -> a new take
  assert.equal((r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--mock")).code, 0, r.out);
  const plan = newestPlan(proj);
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${plan}`, "--cap-usd=0", "--note=test")).code, 0, r.out);
  assert.equal((r = await cli(root, "generate", "run", P, `--plan=${plan}`, "--mock")).code, 0, r.out);
  assert.equal(sha(take), takeSha, "the source take is never changed");
  editDrama(proj, (d) => (d.shots[1].clip = "clips/S02-lipsync-take1.mp4"));
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  const tl = JSON.parse(realReadFileSync(path.join(proj, "audio", "timeline.json"), "utf8"));
  assert.equal(tl.shots[1].clip.playbackRate, 1);
  assert.equal(tl.shots[1].clip.lipSync, true);
  assert.match(tl.shots[1].clip.src, /^upscaled\/S02-lipsync-take1-[0-9a-f]{12}-1080x1920\.mp4$/);
  r = await cli(root, "render", P, "--stills=S02");
  assert.equal(r.code, 0, r.out);
  // the pause before the line changes -> the shot's line audio differs -> the lip-sync take is refused
  editDrama(proj, (d) => (d.shots[1].pre = 0.6));
  r = await cli(root, "voices", P);
  assert.equal(r.code, 1);
  assert.match(r.out, /was lip-synced to other line audio/);
});

test("lip sync (vertical): a paid lip-sync model must declare 9:16; its cost counts in the project budget together with video generation", { skip: !voicevoxUp && "VOICEVOX ENGINE is not running" }, async () => {
  const noVertical = { ...structuredClone(PAID_LIPSYNC), capabilities: { aspectRatios: ["16:9"], aspectRatioSource: "input-video" } };
  const root = makeRoot({ "test-paid-lipsync": structuredClone(PAID_LIPSYNC), "test-landscape-lipsync": noVertical });
  const P = "--project=bud";
  assert.equal((await cli(root, "new", P)).code, 0);
  const proj = path.join(root, "ai-drama-short", "bud");
  makeVideo(path.join(proj, "assets", "clips", "S02-take1.mp4"), "720x1280", 4);
  editDrama(proj, (d) => {
    d.shots[1].clip = "clips/S02-take1.mp4";
    d.shots[1].lipSync = { model: "test-landscape-lipsync" };
    d.shots[1].post = 1.2;
  });
  let r = await cli(root, "voices", P);
  assert.equal(r.code, 0, r.out);
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync");
  assert.equal(r.code, 1);
  assert.match(r.out, /does not declare 9:16/);
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--model=test-paid-lipsync");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /5 second × \$0.014 = \$0.07/, "a 4 s take is billed as 5 s");
  const plan = newestPlan(proj);
  assert.equal((r = await cli(root, "generate", "budget", P, "--cap-usd=0.05", "--note=test budget")).code, 0, r.out);
  r = await cli(root, "generate", "approve", P, `--plan=${plan}`, "--cap-usd=0.07", "--note=test");
  assert.equal(r.code, 1);
  assert.match(r.out, /over the project budget/);
  assert.equal((r = await cli(root, "generate", "budget", P, "--cap-usd=0.10", "--note=test budget")).code, 0, r.out);
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${plan}`, "--cap-usd=0.07", "--note=test")).code, 0, r.out);
  r = await cli(root, "generate", "status", P);
  assert.match(r.out, /reserved by approved plans \$0.07/);
  // never sent here: without --paid nothing is sent
  r = await cli(root, "generate", "run", P, `--plan=${plan}`);
  assert.equal(r.code, 1);
  assert.match(r.out, /needs --paid/);
});

test("isolation: no network call (only the local VOICEVOX ENGINE)", () => {
  assert.equal(fetchCalls, 0);
});
