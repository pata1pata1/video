// ai-drama-short の制作の流れを、一時フォルダの projects root で通しで確かめる（無課金：VOICEVOX はローカル、生成は mock だけ）。
// new（シリーズ）→ check → series-sync → import-image → voices → generate estimate（縦型の検査）→ approve → run（mock 720x1280）
// → clip を採用（1080x1920 に拡大）→ voices → render（静止画・全編）→ safe-preview。横長の素材は拒否されることも確かめる。
// VOICEVOX ENGINE（このPCのローカル・無料）が起動していなければ飛ばす。子プロセスは test/no-real-env.mjs で隔離（API キーなし・本物の .env の中身は渡さない・VOICEVOX 以外への通信は失敗）。
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TYPE = path.resolve(HERE, "..");
const ADS = path.join(TYPE, "scripts", "ads.mjs");
const voicevoxUp = await fetch("http://127.0.0.1:50021/version").then((r) => r.ok).catch(() => false);

const REMOTION = path.resolve(process.env.REMOTION_ROOT ?? path.join(TYPE, "..", "..", "remotion"));
// isolation of every CLI child: no API keys / VIDEO_* in the environment, the real remotion/.env reads as empty, and
// fetch fails except to the local VOICEVOX ENGINE (test/no-real-env.mjs, loaded with --import)
const ENV = { ...process.env, ADS_TEST_REAL_ENV: path.join(REMOTION, ".env") };
for (const n of Object.keys(ENV)) if (/KEY|TOKEN|SECRET/i.test(n) || /^VIDEO_/.test(n)) delete ENV[n];
const GUARD = pathToFileURL(path.join(HERE, "no-real-env.mjs")).href;

const roots = [];
test.after(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});
function makeRoot() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "ads-flow-"));
  roots.push(root);
  fs.mkdirSync(path.join(root, "ai-drama-short"));
  fs.cpSync(path.join(TYPE, "app"), path.join(root, "ai-drama-short", "app"), { recursive: true });
  fs.cpSync(path.join(TYPE, "_shared"), path.join(root, "ai-drama-short", "_shared"), { recursive: true });
  // the "disabled model is refused" check switches the real model off in this temporary copy, so it does not depend on
  // the shipped catalog (fal-kling-v3-std-i2v was enabled there by the user on 2026-12-17)
  const f = path.join(root, "ai-drama-short", "_shared", "models.json");
  const c = JSON.parse(fs.readFileSync(f, "utf8"));
  c.models["fal-kling-v3-std-i2v"].enabled = false;
  fs.writeFileSync(f, JSON.stringify(c, null, 2));
  return root;
}
const ads = (root, ...args) => {
  const r = spawnSync(process.execPath, ["--import", GUARD, ADS, ...args, `--projects-root=${root}`], { encoding: "utf8", env: ENV });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const ff = (...args) => assert.equal(spawnSync("ffmpeg", ["-loglevel", "error", "-y", ...args]).status, 0);
const probe = (file) => {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height,r_frame_rate", "-of", "json", file], { encoding: "utf8" });
  return JSON.parse(r.stdout).streams;
};
const editDrama = (dir, fn) => {
  const f = path.join(dir, "input", "drama.json");
  const d = JSON.parse(fs.readFileSync(f, "utf8"));
  fn(d);
  fs.writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
};
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

test("flow: series → storyboard → mock 720x1280 clip scaled to 1080x1920 → full video and safe-area preview (no paid call)", { skip: !voicevoxUp && "VOICEVOX ENGINE is not running" }, () => {
  const root = makeRoot();
  const P = path.join(root, "ai-drama-short", "ep1");
  const seriesDir = path.join(root, "ai-drama-short", "_shared", "series", "example-series");
  // a series reference image, recorded with its sha256
  ff("-f", "lavfi", "-i", "color=c=0x445566:s=720x1280", "-frames:v", "1", path.join(seriesDir, "a-front.png"));
  const sj = JSON.parse(fs.readFileSync(path.join(seriesDir, "series.json"), "utf8"));
  sj.references = { a: ["a-front.png"] };
  sj.sha256 = { "a-front.png": sha(path.join(seriesDir, "a-front.png")) };
  fs.writeFileSync(path.join(seriesDir, "series.json"), JSON.stringify(sj, null, 2));

  let r = ads(root, "new", "--project=ep1", `--from=${path.join(TYPE, "_shared", "drama.example.json")}`);
  assert.equal(r.code, 0, r.out);
  assert.ok(!JSON.parse(fs.readFileSync(path.join(P, "input", "drama.json"), "utf8")).speakers, "drama.json is kept as written (the series is merged when read)");
  r = ads(root, "check", "--project=ep1");
  assert.equal(r.code, 0, r.out);

  r = ads(root, "series-sync", "--project=ep1");
  assert.equal(r.code, 0, r.out);
  const synced = path.join(P, "assets", "references", "series", "example-series", "a-front.png");
  assert.equal(sha(synced), sj.sha256["a-front.png"]);
  assert.ok(!fs.lstatSync(synced).isSymbolicLink());
  const sources = JSON.parse(fs.readFileSync(path.join(P, "assets", "asset-sources.json"), "utf8"));
  assert.ok(Object.values(sources).some((s) => s.series === "example-series" && s.character === "a"));
  // a changed series image is refused (never silently replaced)
  ff("-f", "lavfi", "-i", "color=c=0x112233:s=720x1280", "-frames:v", "1", path.join(seriesDir, "a-front.png"));
  r = ads(root, "series-sync", "--project=ep1");
  assert.equal(r.code, 1);
  assert.match(r.out, /does not match its recorded sha256/);

  // import-image: 9:16 only, never overwritten, recorded with its source
  const tmpImg = path.join(root, "outside");
  fs.mkdirSync(tmpImg);
  ff("-f", "lavfi", "-i", "color=c=0x334466:s=720x1280", "-frames:v", "1", path.join(tmpImg, "v.png"));
  ff("-f", "lavfi", "-i", "color=c=0x334466:s=1280x720", "-frames:v", "1", path.join(tmpImg, "h.png"));
  r = ads(root, "import-image", "--project=ep1", `--file=${path.join(tmpImg, "h.png")}`, "--as=S02-start.png", "--source=test");
  assert.equal(r.code, 1);
  assert.match(r.out, /1280x720, not 9:16/);
  r = ads(root, "import-image", "--project=ep1", `--file=${path.join(tmpImg, "v.png")}`, "--as=S02-start.png", "--source=made by the test", "--generator=other-tool", "--prompt=a man");
  assert.equal(r.code, 0, r.out);
  r = ads(root, "import-image", "--project=ep1", `--file=${path.join(tmpImg, "v.png")}`, "--as=S02-start.png", "--source=again");
  assert.equal(r.code, 1);
  assert.match(r.out, /never overwritten/);
  const imported = JSON.parse(fs.readFileSync(path.join(P, "assets", "asset-sources.json"), "utf8"))["references-S02-start-png"];
  assert.equal(imported.provider, "external-ai");
  assert.equal(imported.rightsStatus, "unknown");

  // landscape start image → the vertical plan is refused before anything is written
  fs.copyFileSync(path.join(tmpImg, "h.png"), path.join(P, "assets", "references", "S03-land.png"));
  editDrama(P, (d) => {
    d.shots[1].generate = { model: "fal-kling-v3-std-i2v", image: "references/S02-start.png", prompt: "a man answers the phone" };
    d.shots[2].generate = { model: "mock-i2v", image: "references/S03-land.png" };
  });
  r = ads(root, "voices", "--project=ep1");
  assert.equal(r.code, 0, r.out);
  r = ads(root, "generate", "estimate", "--project=ep1", "--shots=S03", "--model=mock-i2v");
  assert.equal(r.code, 1);
  assert.match(r.out, /not a vertical plan[\s\S]*1280x720, not 9:16/);
  r = ads(root, "generate", "estimate", "--project=ep1", "--shots=S02", "--model=replicate-wan-2.2-s2v");
  assert.equal(r.code, 1);
  assert.match(r.out, /does not declare 9:16/);
  r = ads(root, "generate", "estimate", "--project=ep1", "--shots=S02");
  assert.equal(r.code, 2, r.out); // the paid model is disabled in the shipped catalog
  assert.match(r.out, /disabled in the model catalog/);

  r = ads(root, "generate", "estimate", "--project=ep1", "--shots=S02", "--model=mock-i2v-720");
  assert.equal(r.code, 0, r.out);
  const planFile = fs.readdirSync(path.join(P, "input", "generation")).filter((n) => n.startsWith("plan-") && !n.includes("blocked")).map((n) => path.join(P, "input", "generation", n))[0];
  r = ads(root, "generate", "approve", "--project=ep1", `--plan=${planFile}`, "--cap-usd=0", "--note=mock test");
  assert.equal(r.code, 0, r.out);
  r = ads(root, "generate", "run", "--project=ep1", `--plan=${planFile}`, "--mock");
  assert.equal(r.code, 0, r.out);
  const clip = path.join(P, "assets", "clips", "S02-take1.mp4");
  assert.deepEqual(probe(clip).filter((s) => s.codec_type === "video").map((s) => [s.width, s.height]), [[720, 1280]]);

  // a landscape clip is refused (never cropped)
  ff("-f", "lavfi", "-i", "color=c=0x223344:s=1280x720:r=30", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(P, "assets", "clips", "S03-land.mp4"));
  editDrama(P, (d) => {
    delete d.shots[2].generate;
    d.shots[2].clip = "clips/S03-land.mp4";
  });
  r = ads(root, "voices", "--project=ep1");
  assert.equal(r.code, 1);
  assert.match(r.out, /S03: clips\/S03-land\.mp4 is 1280x720, not 9:16/);

  editDrama(P, (d) => {
    delete d.shots[2].clip;
    d.shots[1].clip = "clips/S02-take1.mp4";
  });
  r = ads(root, "voices", "--project=ep1");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /scaled clips\/S02-take1\.mp4 \(720x1280\)/);
  const timeline = JSON.parse(fs.readFileSync(path.join(P, "audio", "timeline.json"), "utf8"));
  assert.equal(timeline.width, 1080);
  assert.equal(timeline.height, 1920);
  assert.deepEqual([timeline.safeArea.top, timeline.safeArea.bottom], [269, 672]);
  assert.equal(timeline.series.episode, 1);
  const s02 = timeline.shots.find((s) => s.id === "S02");
  assert.match(s02.clip.src, /^upscaled\/S02-take1-[0-9a-f]{12}-1080x1920\.mp4$/);
  const up = path.join(P, "intermediate", s02.clip.src);
  assert.deepEqual(probe(up).filter((s) => s.codec_type === "video").map((s) => [s.width, s.height]), [[1080, 1920]]);

  r = ads(root, "render", "--project=ep1", "--stills=all", "--sheet");
  assert.equal(r.code, 0, r.out);
  r = ads(root, "safe-preview", "--project=ep1", "--stills=S01");
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(path.join(P, "intermediate", "safe-preview", "S01.png")));
  r = ads(root, "render", "--project=ep1", "--full");
  assert.equal(r.code, 0, r.out);
  const out = probe(path.join(P, "output", "ep1.mp4"));
  const v = out.find((s) => s.codec_type === "video");
  assert.deepEqual([v.width, v.height, v.r_frame_rate], [1080, 1920, "30/1"]);
  assert.ok(out.some((s) => s.codec_type === "audio"));
  // render-public holds copies of only the clips the timeline uses (assets/ itself is never served)
  const pub = path.join(P, "intermediate", "render-public");
  assert.deepEqual(fs.readdirSync(pub), ["upscaled"]);
  // loudness: -14 LUFS within video-director QC tolerance (±2 LU), true peak ≤ -1 dBTP (the engine lets the peak limit win)
  const lo = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", path.join(P, "output", "ep1.mp4"), "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  const summary = lo.stderr.slice(lo.stderr.lastIndexOf("Summary:"));
  const I = Number(summary.match(/I:\s+(-?[\d.]+) LUFS/)[1]);
  const TP = Number(summary.match(/Peak:\s+(-?[\d.]+) dBFS/)[1]);
  assert.ok(Math.abs(I - -14) <= 2, `integrated loudness ${I}`);
  assert.ok(TP <= -1, `true peak ${TP}`);

  // review #5: a scaled clip replaced by a landscape one after voices is refused at render (never drawn cropped)
  ff("-f", "lavfi", "-i", "color=c=0x223344:s=1920x1080:r=30", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", `${up}.land.mp4`);
  fs.renameSync(`${up}.land.mp4`, up);
  r = ads(root, "render", "--project=ep1", "--stills=S02");
  assert.equal(r.code, 1);
  assert.match(r.out, /S02: upscaled\/.* is now 1920x1080, not 1080x1920 \(changed after voices/);
});

test("cli: help names the vertical commands; unknown command fails; a missing project says how to make one", () => {
  const root = makeRoot();
  let r = ads(root, "help");
  assert.equal(r.code, 0);
  assert.match(r.out, /ai-drama-short: new \| check \| voices \| render \| safe-preview \| series-sync \| import-image/);
  r = ads(root, "check", "--project=nope");
  assert.equal(r.code, 1);
  assert.match(r.out, /ai-drama-short\/nope does not exist \(node scripts\/ads\.mjs new --project=nope\)/);
  r = ads(root, "new", "--project=app");
  assert.equal(r.code, 1, "reserved name");
});
