// 会話劇の共通機能（2026-12-17）：口合わせ（リップシンク）・VOICEVOX と Style-Bert-VITS2 の混在・感情・セリフのない案件・
// 横長の案件予算。無課金・通信なし：
//  - API キーの環境変数を消し、本物の remotion/.env の中身は渡さない（読もうとしたら空のファイル）
//  - fetch を差し替え：このPCの VOICEVOX ENGINE（127.0.0.1:50021、無料）以外は失敗させて回数を数える（0 回であること）
//  - 有料モデルは承認（ファイルの記録）までしか進めない。run --paid は一度も呼ばない。生成は mock だけ
//  - 一時フォルダの projects root だけを使う。Style-Bert-VITS2 は偽のセッションに差し替える（本物は起動しない）
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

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

const { aiDrama, loadGeneration } = await import("../scripts/lib/engine.mjs");
const g = await loadGeneration();
const load = (rel) => import(pathToFileURL(path.join(REMOTION, rel)).href);
const md = await load("src/core/speech/multiEngineDialogue.mjs");
const vp = await load("src/core/speech/voiceProfiles.mjs");
const { parseWav, wavHeader } = await load("src/core/speech/voicevox.mjs");
const { probeMedia } = await load("src/core/media/index.ts");

const voicevoxUp = await localFetch("http://127.0.0.1:50021/version").then((r) => r.ok).catch(() => false);
const NOW = new Date("2026-12-17T12:00:00Z");
const roots = [];
const tmp = (p = "ad-ls-") => {
  const d = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
  roots.push(d);
  return d;
};
test.after(() => {
  fs.readFileSync = realReadFileSync;
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});
const sha = (f) => crypto.createHash("sha256").update(realReadFileSync(f)).digest("hex");
const ffmpeg = (...args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
const makeVideo = (file, { size = "1280x720", seconds = 3, fps = 24 } = {}) => ffmpeg("-f", "lavfi", "-i", `testsrc2=s=${size}:r=${fps}`, "-t", String(seconds), "-c:v", "libx264", "-pix_fmt", "yuv420p", file);
const makeWav = (file, seconds, rate = 24000) => ffmpeg("-f", "lavfi", "-i", `sine=f=220:r=${rate}`, "-t", String(seconds), "-ac", "1", "-c:a", "pcm_s16le", file);

const LIPSYNC = {
  provider: "fal", model: "fal-ai/kling-video/lipsync/audio-to-video", kind: "lipsync", unit: "second", usdPerUnit: 0.014, unitStep: 5,
  priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: "2026-12-17", enabled: true,
  inputs: ["video", "audio"], fieldMap: { video: "video_url", audio: "audio_url" },
  inputLimits: { video: { minSeconds: 2, maxSeconds: 10, minSide: 720, maxSide: 1920, maxBytes: 100 * 1048576 }, audio: { minSeconds: 2, maxSeconds: 60, maxBytes: 5 * 1048576 } },
};
const catalog = () => ({ models: { "paid-lipsync": structuredClone(LIPSYNC), "mock-lipsync": { provider: "mock", model: "local-ffmpeg", kind: "lipsync", unit: "second", inputs: ["video", "audio"], fieldMap: {} } } });
const approve = (plan, capUsd = 1) => ({ planDigest: plan.digest, capUsd, approvedBy: "user", approvedAt: NOW.toISOString() });

// ------------------------------------------------------------------ generation guard: kind lipsync, video input, billing

test("billing: unitStep rounds the real seconds UP (Kling LipSync: 5 s steps), minUnits; models without them are unchanged", () => {
  const m = LIPSYNC;
  assert.equal(g.jobUnits({ seconds: 3.04 }, m), 5);
  assert.equal(g.jobUnits({ seconds: 5 }, m), 5);
  assert.equal(g.jobUnits({ seconds: 5.01 }, m), 10);
  assert.equal(g.jobUnits({ seconds: 2.5 }, { ...m, unitStep: undefined, minUnits: 4 }), 4);
  assert.equal(g.jobUnits({ seconds: 3.1 }, { unit: "second" }), 3.1);
  // every existing catalog entry without the new fields keeps its model hash (approved plans stay valid)
  const oldHash = (x) => {
    const { provider, model, kind, unit, usdPerUnit, priceStatus, priceCheckedAt, enabled, inputs, fieldMap, fixed, allowedParams, secondsOptions, secondsAsString, size } = x;
    const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v));
    return crypto.createHash("sha256").update(stable({ provider, model, kind, unit, usdPerUnit, priceStatus, priceCheckedAt, enabled, inputs, fieldMap, fixed, allowedParams, secondsOptions, secondsAsString, size })).digest("hex");
  };
  let checked = 0;
  for (const t of ["ai-drama", "ai-drama-short"]) {
    const c = JSON.parse(realReadFileSync(path.join(TYPE, "..", t, "_shared", "models.json"), "utf8"));
    for (const [key, x] of Object.entries(c.models)) {
      if (x.unitStep !== undefined || x.minUnits !== undefined || x.inputLimits !== undefined) continue;
      assert.equal(g.modelHash(x), oldHash(x), `${t} ${key}`);
      checked++;
    }
  }
  assert.ok(checked >= 8);
});

test("estimate: a lip-sync job hashes the source video AND the line audio; 3.04 s of Kling LipSync is billed as 5 s ($0.07)", () => {
  const d = tmp();
  const video = path.join(d, "S01-take1.mp4");
  const audio = path.join(d, "S01.wav");
  makeVideo(video, { seconds: 3.04 });
  makeWav(audio, 3);
  const plan = g.createPlan([{ id: "S01", model: "paid-lipsync", video, audio, seconds: 3.1, output: path.join(d, "S01-lipsync-take1.mp4") }], catalog(), { now: NOW });
  assert.deepEqual(plan.blockers, []);
  const it = plan.estimate.items[0];
  assert.equal(it.units, 5);
  assert.equal(it.usd, 0.07);
  assert.equal(it.inputHashes.video, sha(video));
  assert.equal(it.inputHashes.audio, sha(audio));
  // a missing input is a blocker; another kind of model is not a lip-sync model
  const p2 = g.createPlan([{ id: "S01", model: "paid-lipsync", audio, seconds: 3, output: path.join(d, "x.mp4") }], catalog(), { now: NOW });
  assert.ok(p2.blockers.some((b) => /needs video/.test(b)));
});

test("input limits: too short audio, too small / large picture and too big files are found before a plan (ffprobe, free)", async () => {
  const d = tmp();
  const ok = { id: "S01", model: "paid-lipsync", video: path.join(d, "v.mp4"), audio: path.join(d, "a.wav") };
  makeVideo(ok.video, { seconds: 3 });
  makeWav(ok.audio, 3);
  assert.deepEqual(await g.checkInputLimits(ok, LIPSYNC), []);
  const shortAudio = { ...ok, audio: path.join(d, "short.wav") };
  makeWav(shortAudio.audio, 1.5);
  assert.match((await g.checkInputLimits(shortAudio, LIPSYNC)).join("\n"), /needs at least 2 s/);
  const small = { ...ok, video: path.join(d, "small.mp4") };
  makeVideo(small.video, { size: "640x360" });
  assert.match((await g.checkInputLimits(small, LIPSYNC)).join("\n"), /each side >= 720/);
  const long = { ...ok, video: path.join(d, "long.mp4") };
  makeVideo(long.video, { seconds: 11 });
  assert.match((await g.checkInputLimits(long, LIPSYNC)).join("\n"), /up to 10 s/);
  const tiny = { ...LIPSYNC, inputLimits: { audio: { maxBytes: 1000 } } };
  assert.match((await g.checkInputLimits(ok, tiny)).join("\n"), /accepts up to/);
});

test("run: a source video or line audio replaced after the approval is never sent (nothing reaches the provider)", async () => {
  for (const which of ["video", "audio"]) {
    const d = tmp();
    const job = { id: "S01", model: "paid-lipsync", video: path.join(d, "v.mp4"), audio: path.join(d, "a.wav"), seconds: 3, output: path.join(d, "out.mp4") };
    makeVideo(job.video, { seconds: 3 });
    makeWav(job.audio, 3);
    const cat = catalog();
    const plan = g.createPlan([job], cat, { now: NOW });
    if (which === "video") makeVideo(job.video, { seconds: 3, size: "1280x720", fps: 30 });
    else makeWav(job.audio, 3, 48000);
    let sent = 0;
    const fake = { run: async () => { sent += 1; } };
    await assert.rejects(g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, providers: { fal: fake } }), /changed since the estimate|not approved/);
    assert.equal(sent, 0, which);
    assert.ok(!fs.existsSync(job.output));
  }
});

test("mock lip sync: a new take of the same size, frame rate and length with the line audio; the source is never changed; one run per approval", async () => {
  const d = tmp();
  const job = { id: "S01", model: "mock-lipsync", video: path.join(d, "S01-take1.mp4"), audio: path.join(d, "S01.wav"), seconds: 4, output: path.join(d, "S01-lipsync-take1.mp4") };
  makeVideo(job.video, { seconds: 4, size: "1280x720", fps: 24 });
  makeWav(job.audio, 3.2);
  const before = sha(job.video);
  const cat = catalog();
  const plan = g.createPlan([job], cat, { now: NOW });
  assert.equal(plan.estimate.totalUsd, 0);
  const r = await g.runApprovedPlan(plan, approve(plan, 0), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW });
  assert.ok(r.ok);
  const [src, out] = [await probeMedia(job.video), await probeMedia(job.output)];
  assert.equal(out.video.width, 1280);
  assert.equal(out.video.height, 720);
  assert.ok(Math.abs(out.durationSeconds - src.durationSeconds) < 0.1, `${out.durationSeconds} vs ${src.durationSeconds}`);
  assert.ok(out.audio, "the line audio is in the take");
  assert.equal(sha(job.video), before, "source take unchanged");
  await assert.rejects(g.runApprovedPlan(plan, approve(plan, 0), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW }), /already ran/);
});

// ------------------------------------------------------------------ voices: engines, emotions, format, silent dramas

/** A PCM WAV (sine bursts) at rate / amplitude. */
function wavBytes({ rate = 44100, seconds = 1, amp = 0.9, bursts = [[0.1, 0.4], [0.5, 0.9]] } = {}) {
  const n = Math.round(rate * seconds);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const on = bursts.some(([s, e]) => t >= s && t < e);
    data.writeInt16LE(Math.round((on ? amp : 0) * 32767 * Math.sin(2 * Math.PI * 200 * t)), i * 2);
  }
  return Buffer.concat([wavHeader(data.length, { channels: 1, sampleRate: rate, bitsPerSample: 16 }), data]);
}
const vvLine = (l, rate = 24000) => ({ ...l, wav: parseWav(wavBytes({ rate, amp: 0.2 })), seconds: 1, kana: "", moras: [[0.1, 0.2]], cached: true });

test("voices: VOICEVOX only and no emotion -> exactly the 2026-12-15 call (voices keyed by speaker); no line -> no engine at all", async () => {
  const calls = [];
  const deps = { synthesizeDialogue: async (a) => (calls.push(a), { engineVersion: "0.25.2", format: parseWav(wavBytes({ rate: 24000 })), lines: a.lines.map((l) => vvLine(l)) }) };
  const speakers = { a: { voice: { styleId: 11, speedScale: 1 } }, b: { voice: { styleId: 84 } } };
  const r = await md.synthesizeDramaDialogue({ speakers, lines: [{ id: "S01", speaker: "a", text: "x" }, { id: "S02", speaker: "b", text: "y" }], cacheDir: tmp(), deps });
  assert.equal(r.label, "VOICEVOX 0.25.2");
  assert.deepEqual(calls[0].voices, { a: { styleId: 11, speedScale: 1 }, b: { styleId: 84 } });
  assert.deepEqual(calls[0].lines, [{ id: "S01", voice: "a", text: "x" }, { id: "S02", voice: "b", text: "y" }]);
  const none = await md.synthesizeDramaDialogue({ speakers: {}, lines: [], cacheDir: tmp(), deps: { synthesizeDialogue: () => assert.fail("no engine for a silent drama") } });
  assert.deepEqual(none.lines, []);
  assert.equal(none.format.sampleRate, 24000);
});

test("voices: emotions switch the VOICEVOX style / speed per line; Style-Bert-VITS2 lines are converted to the same format at VOICEVOX's level", async () => {
  const calls = [];
  const sessions = [];
  const deps = {
    synthesizeDialogue: async (a) => (calls.push(a), { engineVersion: "0.25.2", format: parseWav(wavBytes({ rate: 24000 })), lines: a.lines.map((l) => vvLine(l)) }),
    sbv2Styles: () => ["Neutral", "Happy", "Sad"],
    createSbv2Session: (o) => {
      const s = { o, closed: false, close() { s.closed = true; }, synth: async () => ({ bytes: wavBytes({ rate: 44100, amp: 0.95 }), wav: parseWav(wavBytes({ rate: 44100, amp: 0.95 })), cached: false }) };
      sessions.push(s);
      return s;
    },
  };
  const speakers = {
    a: { voice: { styleId: 2, emotions: { joy: { styleId: 0, speedScale: 1.1 } } } },
    b: { voice: { engine: "sbv2", model: "jvnv-F1-jp", gainDb: -2, emotions: { joy: { style: "Happy" }, sad: { style: "Sad", length: 1.1 } } } },
  };
  const lines = [
    { id: "S01", speaker: "a", text: "x" }, { id: "S02", speaker: "a", text: "y", emotion: "joy" },
    { id: "S03", speaker: "b", text: "z" }, { id: "S04", speaker: "b", text: "w", emotion: "joy" }, { id: "S05", speaker: "b", text: "v", emotion: "sad" },
  ];
  const r = await md.synthesizeDramaDialogue({ speakers, lines, cacheDir: tmp(), deps });
  assert.deepEqual(calls[0].voices, { "a#": { styleId: 2 }, "a#joy": { styleId: 0, speedScale: 1.1 } });
  assert.deepEqual(r.lines.map((l) => [l.id, l.engine]), [["S01", "voicevox"], ["S02", "voicevox"], ["S03", "sbv2"], ["S04", "sbv2"], ["S05", "sbv2"]]);
  assert.deepEqual(sessions.map((s) => [s.o.style, s.o.length]), [["Neutral", 1], ["Happy", 1], ["Sad", 1.1]]);
  assert.ok(sessions.every((s) => s.closed), "every worker session is closed");
  for (const l of r.lines.filter((x) => x.engine === "sbv2")) {
    assert.equal(l.wav.sampleRate, 24000);
    assert.equal(l.wav.channels, 1);
    assert.ok(Math.abs(md.peakDb(l.wav) - (md.SBV2_LINE_PEAK_DB - 2)) < 0.6, `peak ${md.peakDb(l.wav)}`);
    assert.ok(l.moras.length >= 2, "mouth timing from the waveform");
    assert.ok(Math.abs(l.seconds - 1) < 0.01);
  }
  // a model whose styles cannot be read (not installed / broken config.json) is not used: nothing is synthesized
  sessions.length = 0;
  await assert.rejects(md.synthesizeDramaDialogue({ speakers, lines: [{ id: "S03", speaker: "b", text: "z" }], cacheDir: tmp(), deps: { ...deps, sbv2Styles: () => null } }), /not installed or its config\.json/);
  assert.equal(sessions.length, 0);
  // an unknown style stops before anything is synthesized
  const bad = { ...speakers, b: { voice: { engine: "sbv2", model: "jvnv-F1-jp", emotions: { joy: { style: "Joyful" } } } } };
  await assert.rejects(md.synthesizeDramaDialogue({ speakers: bad, lines: [{ id: "S04", speaker: "b", text: "w", emotion: "joy" }], cacheDir: tmp(), deps }), /no style "Joyful"/);
  assert.equal(sessions.length, 0);
});

test("voices: mouth timing from the waveform follows the voiced parts", () => {
  const moras = md.amplitudeMoras(parseWav(wavBytes({ rate: 24000, seconds: 1.2, bursts: [[0.1, 0.25], [0.6, 1.0]] })));
  assert.ok(moras.length >= 3);
  assert.ok(moras[0][0] >= 0.08 && moras[0][0] <= 0.12, JSON.stringify(moras));
  assert.ok(moras.every(([s, e]) => !(s > 0.27 && e < 0.58)), "nothing in the pause");
  assert.ok(moras.at(-1)[1] <= 1.02);
});

test("check: voices and emotions are validated; an older voice with an extra field still works (warning only)", () => {
  const problems = [];
  const warnings = [];
  vp.checkVoice("a", { styleId: 11, speedScale: 1, memo: "x" }, problems, warnings);
  assert.deepEqual(problems, []);
  assert.match(warnings.join("\n"), /voice.memo is not a voicevox setting/);
  const p2 = [];
  vp.checkVoice("b", { engine: "sbv2", model: "../x" }, p2);
  vp.checkVoice("c", { engine: "sbv2", model: "jvnv-F1-jp", length: 3, emotions: { Joy: { style: "Happy" }, sad: {} } }, p2);
  vp.checkVoice("d", { engine: "openai", model: "x" }, p2);
  vp.checkVoice("e", { styleId: 2, emotions: { joy: { style: "Happy" } } }, p2);
  const all = p2.join("\n");
  assert.match(all, /speaker b: voice.model/);
  assert.match(all, /length must be 0.5-2/);
  assert.match(all, /emotion names are lower-case/);
  assert.match(all, /emotion sad: must set at least one/);
  assert.match(all, /voice.engine must be one of voicevox, sbv2/);
  assert.match(all, /style is not a voicevox emotion setting/);
  const p3 = [];
  vp.checkLineEmotion("S01", { speaker: "a", emotion: "angry" }, { styleId: 2, emotions: { joy: { styleId: 0 } } }, p3);
  assert.match(p3[0], /emotion "angry" is not set for speaker a \(known: joy\)/);
});

// ------------------------------------------------------------------ the landscape CLI (in this process; VOICEVOX local only)

async function cli(root, ...args) {
  const out = [];
  const [log, err, warn] = [console.log, console.error, console.warn];
  console.log = (...a) => out.push(a.join(" "));
  console.error = (...a) => out.push(a.join(" "));
  console.warn = (...a) => out.push(a.join(" "));
  try {
    return { code: await aiDrama.runAiDramaCli([...args, `--projects-root=${root}`]), out: out.join("\n") };
  } catch (e) {
    return { code: 1, out: `${out.join("\n")}\n${e.message}` };
  } finally {
    Object.assign(console, { log, error: err, warn });
  }
}
function makeRoot(models) {
  const root = tmp("ad-ls-root-");
  fs.mkdirSync(path.join(root, "ai-drama"));
  for (const d of ["app", "_shared"]) fs.cpSync(path.join(TYPE, d), path.join(root, "ai-drama", d), { recursive: true });
  const f = path.join(root, "ai-drama", "_shared", "models.json");
  const c = JSON.parse(realReadFileSync(f, "utf8"));
  // the "disabled model is refused" check switches the real lip-sync model off in this temporary copy, so it does not
  // depend on the shipped catalog (fal-kling-lipsync was enabled there by the user on 2026-12-18)
  c.models["fal-kling-lipsync"].enabled = false;
  if (models) Object.assign(c.models, models);
  fs.writeFileSync(f, JSON.stringify(c, null, 2));
  return root;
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

test("silent drama: no speaker, no line, no sound -> voices needs no voice engine and writes a silent soundtrack of the right length", async () => {
  const root = makeRoot();
  const src = path.join(root, "silent.json");
  // "speakers" left out altogether (not even {}): check, voices and the timeline all work without it
  fs.writeFileSync(src, JSON.stringify({ title: "silent", video: { width: 1920, height: 1080, fps: 30 }, characters: {}, shots: [{ id: "S01", visual: "title", duration: 2 }, { id: "S02", visual: "room-wide", duration: 1.5 }] }));
  let r = await cli(root, "new", "--project=quiet", `--from=${src}`);
  assert.equal(r.code, 0, r.out);
  r = await cli(root, "check", "--project=quiet");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /0 lines, 0 voices/);
  r = await cli(root, "voices", "--project=quiet");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no lines: silent shots only/);
  assert.match(r.out, /silent soundtrack/);
  const proj = path.join(root, "ai-drama", "quiet");
  const s = await probeMedia(path.join(proj, "audio", "soundtrack.m4a"));
  assert.ok(Math.abs(s.durationSeconds - 3.5) < 0.05, String(s.durationSeconds));
  const tl = JSON.parse(realReadFileSync(path.join(proj, "audio", "timeline.json"), "utf8"));
  assert.equal(tl.totalFrames, 105);
  assert.deepEqual(tl.credits, []);
  // a line without a speaker is still a problem
  editDrama(proj, (d) => (d.shots[0].line = { speaker: "a", text: "x" }));
  r = await cli(root, "check", "--project=quiet");
  assert.equal(r.code, 1);
  assert.match(r.out, /no speakers/);
});

test("lip sync (landscape): mock take -> estimate --lipsync -> approve -> run -> adopted take is played at normal speed and only with its own line", { skip: !voicevoxUp && "VOICEVOX ENGINE is not running" }, async () => {
  const root = makeRoot();
  const P = "--project=ls";
  let r = await cli(root, "new", P);
  assert.equal(r.code, 0, r.out);
  const proj = path.join(root, "ai-drama", "ls");
  editDrama(proj, (d) => (d.shots[1].generate = { model: "mock-i2v", seconds: 6, prompt: "talking" }));
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // the picture take (mock, free)
  assert.equal((r = await cli(root, "generate", "estimate", P, "--shots=S02", "--mock")).code, 0, r.out);
  let plan = newestPlan(proj);
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${plan}`, "--cap-usd=0", "--note=test")).code, 0, r.out);
  assert.equal((r = await cli(root, "generate", "run", P, `--plan=${plan}`, "--mock")).code, 0, r.out);
  const take = path.join(proj, "assets", "clips", "S02-take1.mp4");
  const takeSha = sha(take);
  editDrama(proj, (d) => {
    d.shots[1].clip = "clips/S02-take1.mp4";
    d.shots[1].lipSync = { model: "fal-kling-lipsync" };
    d.shots[1].post = 1.2; // the shot (and its line audio) must be at least 2 s for Kling LipSync
  });
  // lipSync only on a shot with a line
  editDrama(proj, (d) => (d.shots[0].lipSync = { model: "mock-lipsync", video: "clips/S02-take1.mp4" }));
  assert.match((await cli(root, "check", P)).out, /lipSync is only for a shot with a line/);
  editDrama(proj, (d) => delete d.shots[0].lipSync);
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // the real model is disabled in the catalog: blocked, nothing to approve
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync");
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /fal-kling-lipsync is disabled/);
  assert.match(r.out, /10 second × \$0.014 = \$0.14/, "a 6 s take is billed as 10 s (5 s steps)");
  // the free mock: a new take, the source unchanged
  assert.equal((r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--mock")).code, 0, r.out);
  plan = newestPlan(proj);
  const pj = JSON.parse(realReadFileSync(plan, "utf8"));
  assert.equal(pj.jobs[0].video, take);
  assert.equal(pj.jobs[0].audio, path.join(proj, "audio", "lines", "S02.wav"));
  assert.match(pj.jobs[0].output, /S02-lipsync-take1\.mp4$/);
  assert.equal((r = await cli(root, "generate", "run", P, `--plan=${plan}`, "--mock")).code, 1, "no approval, no run");
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${plan}`, "--cap-usd=0", "--note=test")).code, 0, r.out);
  assert.equal((r = await cli(root, "generate", "run", P, `--plan=${plan}`, "--mock")).code, 0, r.out);
  assert.match(r.out, /Lip-sync takes are not used until a person checks them/);
  assert.equal((r = await cli(root, "generate", "run", P, `--plan=${plan}`, "--mock")).code, 1, "one run per approval");
  assert.equal(sha(take), takeSha, "the source take is never changed");
  const sources = JSON.parse(realReadFileSync(path.join(proj, "assets", "asset-sources.json"), "utf8"));
  assert.equal(sources["clips-S02-lipsync-take1-mp4"].lipSyncOf, "clips/S02-take1.mp4");
  // a person adopts it: normal speed, marked as lip sync
  editDrama(proj, (d) => (d.shots[1].clip = "clips/S02-lipsync-take1.mp4"));
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  const tl = JSON.parse(realReadFileSync(path.join(proj, "audio", "timeline.json"), "utf8"));
  assert.deepEqual(tl.shots[1].clip, { src: "clips/S02-lipsync-take1.mp4", playbackRate: 1, lipSync: true });
  assert.equal(tl.shots[1].lipSync, undefined);
  // the line changes after the lip sync: the take is refused (the mouth would not match), and the previous soundtrack and
  // timeline stay as they were, together (a render never mixes a new soundtrack with an old timeline)
  const soundtrack = path.join(proj, "audio", "soundtrack.m4a");
  const timelineFile = path.join(proj, "audio", "timeline.json");
  const [stSha, tlSha] = [sha(soundtrack), sha(timelineFile)];
  editDrama(proj, (d) => (d.shots[1].line.text += "ね"));
  r = await cli(root, "voices", P);
  assert.equal(r.code, 1);
  assert.match(r.out, /was lip-synced to other line audio/);
  assert.equal(sha(soundtrack), stSha, "soundtrack not replaced");
  assert.equal(sha(timelineFile), tlSha, "timeline not replaced");
  editDrama(proj, (d) => (d.shots[1].line.text = d.shots[1].line.text.slice(0, -1)));
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // a soundtrack newer than the timeline (voices stopped half-way) is not rendered
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(soundtrack, later, later);
  r = await cli(root, "render", P, "--stills=S02");
  assert.equal(r.code, 1);
  assert.match(r.out, /newer than audio\/timeline\.json/);
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // the same lip-sync take used for ANOTHER shot (made for S02, adopted for S03) is refused
  editDrama(proj, (d) => (d.shots[2].clip = "clips/S02-lipsync-take1.mp4"));
  r = await cli(root, "voices", P);
  assert.equal(r.code, 1);
  assert.match(r.out, /S03: clips\/S02-lipsync-take1\.mp4 is named as a lip-sync take but this project's records/);
  editDrama(proj, (d) => delete d.shots[2].clip);
  // any "-lipsync-" name without a record (not only -lipsync-takeN.mp4) is refused, even with the take's exact content
  fs.copyFileSync(path.join(proj, "assets", "clips", "S02-lipsync-take1.mp4"), path.join(proj, "assets", "clips", "S02-lipsync-final.mp4"));
  editDrama(proj, (d) => (d.shots[1].clip = "clips/S02-lipsync-final.mp4"));
  r = await cli(root, "voices", P);
  assert.equal(r.code, 1);
  assert.match(r.out, /S02-lipsync-final\.mp4 is named as a lip-sync take/);
  editDrama(proj, (d) => (d.shots[1].clip = "clips/S02-take1.mp4"));
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // a plan edited by hand to lip-sync S02's take to ANOTHER shot's line audio, or without the shot's length, is refused
  assert.equal((r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--mock")).code, 0, r.out);
  const handPlan = newestPlan(proj);
  for (const edit of [(j) => (j.audio = path.join(proj, "audio", "lines", "S01.wav")), (j) => delete j.shotSeconds]) {
    const pj = JSON.parse(realReadFileSync(handPlan, "utf8"));
    edit(pj.jobs[0]);
    const f = path.join(proj, "input", "generation", `plan-hand-${Math.random().toString(36).slice(2)}.json`);
    fs.writeFileSync(f, JSON.stringify(pj, null, 2));
    r = await cli(root, "generate", "approve", P, `--plan=${f}`, "--cap-usd=0", "--note=test");
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /this shot's own line|shotSeconds\) is missing/);
  }
  editDrama(proj, (d) => (d.shots[1].clip = "clips/S02-lipsync-take1.mp4"));
  assert.equal((r = await cli(root, "voices", P)).code, 0, r.out);
  // the whole projects root moved to another place (e.g. handed over to another machine): the take is still recognized
  const moved = `${root}-moved`;
  fs.renameSync(root, moved);
  roots.push(moved);
  try {
    r = await cli(moved, "voices", P);
    assert.equal(r.code, 0, r.out);
    const tlMoved = JSON.parse(realReadFileSync(path.join(moved, "ai-drama", "ls", "audio", "timeline.json"), "utf8"));
    assert.equal(tlMoved.shots[1].clip.lipSync, true);
  } finally {
    fs.renameSync(moved, root);
  }
  // a file only NAMED like a lip-sync take (not in this project's records) is refused
  fs.copyFileSync(take, path.join(proj, "assets", "clips", "S02-lipsync-take9.mp4"));
  editDrama(proj, (d) => (d.shots[1].clip = "clips/S02-lipsync-take9.mp4"));
  r = await cli(root, "voices", P);
  assert.equal(r.code, 1);
  assert.match(r.out, /named as a lip-sync take but this project's records/);
  // a source take of another shape (4:3) or shorter than the shot is refused before any plan
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=960x720:r=24", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(proj, "assets", "clips", "S02-take2.mp4"));
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=1280x720:r=24", "-t", "0.8", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(proj, "assets", "clips", "S02-take3.mp4"));
  editDrama(proj, (d) => {
    d.shots[1].clip = "clips/S02-take1.mp4";
    d.shots[1].lipSync.video = "clips/S02-take2.mp4";
  });
  assert.equal((await cli(root, "voices", P)).code, 0);
  const plansBefore = fs.readdirSync(path.join(proj, "input", "generation")).length;
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--mock");
  assert.equal(r.code, 1);
  assert.match(r.out, /960x720, not 1920x1080's shape/);
  editDrama(proj, (d) => (d.shots[1].lipSync.video = "clips/S02-take3.mp4"));
  assert.equal((await cli(root, "voices", P)).code, 0);
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync", "--mock");
  assert.equal(r.code, 1);
  assert.match(r.out, /shorter than the shot's line audio/);
  assert.equal(fs.readdirSync(path.join(proj, "input", "generation")).length, plansBefore, "nothing written");
  // a shot without lipSync named explicitly
  r = await cli(root, "generate", "estimate", P, "--shots=S01", "--lipsync", "--mock");
  assert.match(r.out, /S01: no "lipSync"/);
});

test("project budget (landscape, 2026-12-17): video generation and lip sync count together; nothing is set automatically; no paid call", { skip: !voicevoxUp && "VOICEVOX ENGINE is not running" }, async () => {
  // an enabled paid lip-sync model ONLY in this temp catalog; only estimate / approve (records) are used, never run
  const root = makeRoot({ "test-paid-lipsync": { ...structuredClone(LIPSYNC), priceCheckedAt: new Date().toISOString().slice(0, 10) } });
  const P = "--project=bud";
  assert.equal((await cli(root, "new", P)).code, 0);
  const proj = path.join(root, "ai-drama", "bud");
  const gen = path.join(proj, "input", "generation");
  fs.mkdirSync(path.join(proj, "assets", "clips"), { recursive: true });
  makeVideo(path.join(proj, "assets", "clips", "S02-take1.mp4"), { seconds: 6 });
  editDrama(proj, (d) => {
    d.shots[1].clip = "clips/S02-take1.mp4";
    d.shots[1].lipSync = { model: "test-paid-lipsync" };
    d.shots[1].post = 1.2;
  });
  let r = await cli(root, "voices", P);
  assert.equal(r.code, 0, r.out);
  r = await cli(root, "generate", "status", P);
  assert.match(r.out, /project budget: not set/);
  assert.ok(!fs.existsSync(path.join(gen, "budget.json")), "never set automatically");
  r = await cli(root, "generate", "estimate", P, "--shots=S02", "--lipsync");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /10 second × \$0.014 = \$0.14/, "6.0 s take -> 10 s (5 s steps)");
  const lipPlan = newestPlan(proj);
  // no budget: a paid plan cannot be approved
  r = await cli(root, "generate", "approve", P, `--plan=${lipPlan}`, "--cap-usd=0.20", "--note=test");
  assert.equal(r.code, 1);
  assert.match(r.out, /no project budget/);
  assert.equal(fs.readdirSync(gen).filter((n) => n.startsWith("approval-")).length, 0);
  // a video-generation plan (paid, made here directly; it is never run) + the lip sync must fit together
  const catalogFile = path.join(root, "ai-drama", "_shared", "models.json");
  const cat = JSON.parse(realReadFileSync(catalogFile, "utf8"));
  cat.models["test-paid-i2v"] = { provider: "fal", model: "fal-ai/x/image-to-video", kind: "i2v", unit: "second", usdPerUnit: 0.14, priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: new Date().toISOString().slice(0, 10), enabled: true, inputs: ["prompt"], fieldMap: { prompt: "prompt" } };
  fs.writeFileSync(catalogFile, JSON.stringify(cat, null, 2));
  const i2v = g.createPlan([{ id: "S03", model: "test-paid-i2v", prompt: "x", seconds: 3, output: path.join(proj, "assets", "clips", "S03-take1.mp4") }], cat);
  const i2vPlan = path.join(gen, "plan-2026-12-17T00-00-00-000Z.json");
  fs.writeFileSync(i2vPlan, JSON.stringify(i2v, null, 2));
  assert.equal((r = await cli(root, "generate", "budget", P, "--cap-usd=0.60", "--note=test budget")).code, 0, r.out);
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${i2vPlan}`, "--cap-usd=0.50", "--note=test")).code, 0, r.out);
  r = await cli(root, "generate", "approve", P, `--plan=${lipPlan}`, "--cap-usd=0.20", "--note=test");
  assert.equal(r.code, 1, "0.50 + 0.20 > 0.60");
  assert.match(r.out, /over the project budget/);
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${lipPlan}`, "--cap-usd=0.10", "--note=test")).code, 1, "a cap below the estimate is refused");
  assert.equal((r = await cli(root, "generate", "budget", P, "--cap-usd=0.70", "--note=test budget")).code, 0, r.out);
  assert.equal((r = await cli(root, "generate", "approve", P, `--plan=${lipPlan}`, "--cap-usd=0.20", "--note=test")).code, 0, r.out);
  r = await cli(root, "generate", "status", P);
  assert.match(r.out, /reserved by approved plans \$0.7; left \$0/);
  // the paid plan is never run here: run without --paid is refused before anything is sent
  r = await cli(root, "generate", "run", P, `--plan=${lipPlan}`);
  assert.equal(r.code, 1);
  assert.match(r.out, /needs --paid/);
});

test("isolation: no network call (only the local VOICEVOX ENGINE)", () => {
  assert.equal(fetchCalls, 0);
});
