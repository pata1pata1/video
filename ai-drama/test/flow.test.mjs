// ai-drama の制作の流れを、一時フォルダの projects root で通しで確かめる（無課金：VOICEVOX はローカル、生成は mock だけ）。
// new → check → voices → generate estimate（本物のモデルは BLOCKED／--mock は通る）→ approve → run → clip を採用 → voices → render（静止画）
// VOICEVOX ENGINE が起動していなければ飛ばす。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aiDrama } from "../scripts/lib/engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TYPE = path.resolve(HERE, "..");
const AD = path.join(TYPE, "scripts", "ad.mjs");

const voicevoxUp = await fetch("http://127.0.0.1:50021/version").then((r) => r.ok).catch(() => false);

// Every root made here is removed when the tests end, passed or failed (they were left in the temp folder).
const roots = [];
after(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ad-flow-"));
  roots.push(root);
  fs.mkdirSync(path.join(root, "ai-drama"));
  fs.cpSync(path.join(TYPE, "app"), path.join(root, "ai-drama", "app"), { recursive: true });
  fs.cpSync(path.join(TYPE, "_shared"), path.join(root, "ai-drama", "_shared"), { recursive: true });
  return root;
}
const ad = (root, ...args) => {
  const r = spawnSync(process.execPath, [AD, ...args, `--projects-root=${root}`], { encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

test("checkDrama: landscape 1920x1080 only, known speakers, lines or durations", () => {
  const base = JSON.parse(fs.readFileSync(path.join(TYPE, "_shared", "drama.example.json"), "utf8"));
  assert.deepEqual(aiDrama.checkDrama(base).problems, []);
  const vertical = { ...base, video: { width: 1080, height: 1920, fps: 30 } };
  assert.match(aiDrama.checkDrama(vertical).problems.join(), /landscape 16:9 only/);
  const badSpeaker = { ...base, shots: [{ id: "S01", visual: "voice", line: { speaker: "zz", text: "x" } }] };
  assert.match(aiDrama.checkDrama(badSpeaker).problems.join(), /unknown speaker zz/);
  const noLen = { ...base, shots: [{ id: "S01", visual: "title" }] };
  assert.match(aiDrama.checkDrama(noLen).problems.join(), /needs duration/);
  const clipOut = { ...base, shots: [{ id: "S01", visual: "title", duration: 1, clip: "../x.mp4" }] };
  assert.match(aiDrama.checkDrama(clipOut).problems.join(), /inside assets/);
});

test("flow: storyboard -> mock generation -> clip in the picture (no paid call)", { skip: !voicevoxUp && "VOICEVOX ENGINE is not running" }, () => {
  const root = makeRoot();
  const drama = JSON.parse(fs.readFileSync(path.join(TYPE, "_shared", "drama.example.json"), "utf8"));
  drama.shots[1].generate = { model: "replicate-wan-2.2-s2v", image: "references/a.png", prompt: "talking" };
  drama.shots[0].generate = { model: "fal-kling-v3-pro-i2v", prompt: "room" };
  const src = path.join(root, "drama.json");
  fs.writeFileSync(src, JSON.stringify(drama));

  let r = ad(root, "new", "--project=t1", `--from=${src}`);
  assert.equal(r.code, 0, r.out);
  assert.equal(ad(root, "new", "--project=t1", `--from=${src}`).code, 1, "never recreated");
  r = ad(root, "check", "--project=t1");
  assert.equal(r.code, 0, r.out);
  r = ad(root, "voices", "--project=t1");
  assert.equal(r.code, 0, r.out);
  const proj = path.join(root, "ai-drama", "t1");
  for (const f of ["audio/soundtrack.m4a", "audio/timeline.json", "audio/subtitles.srt", "audio/lines/S02.wav", "audio/lines/S03.wav"]) assert.ok(fs.existsSync(path.join(proj, f)), f);

  // the storyboard frame of S02 becomes the reference image (start frame) for its generation
  r = ad(root, "render", "--project=t1", "--stills=S02");
  assert.equal(r.code, 0, r.out);
  const still = fs.readdirSync(path.join(proj, "intermediate", "stills")).find((f) => f.startsWith("S02-"));
  fs.mkdirSync(path.join(proj, "assets", "references"), { recursive: true });
  fs.copyFileSync(path.join(proj, "intermediate", "stills", still), path.join(proj, "assets", "references", "a.png"));
  fs.rmSync(path.join(proj, "intermediate", "stills"), { recursive: true });

  // real models: blocked (price unverified / disabled / missing reference) and nothing is written to assets
  r = ad(root, "generate", "estimate", "--project=t1", "--shots=S01,S02");
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /BLOCKED/);
  assert.match(r.out, /disabled/);
  assert.match(r.out, /no price confirmed/);

  // the same shots with the free mock: estimate -> approve -> run
  r = ad(root, "generate", "estimate", "--project=t1", "--shots=S01,S02", "--mock");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /total \$0/);
  const plan = path.join(proj, "input", "generation", fs.readdirSync(path.join(proj, "input", "generation")).find((f) => f.startsWith("plan-") && !f.includes("-blocked")));
  assert.equal(ad(root, "generate", "run", "--project=t1", `--plan=${plan}`).code, 1, "no approval, no run");
  r = ad(root, "generate", "approve", "--project=t1", `--plan=${plan}`, "--cap-usd=0", "--note=test (mock, free)");
  assert.equal(r.code, 0, r.out);
  // a plan only runs in its own project
  assert.equal(ad(root, "new", "--project=t2").code, 0);
  r = ad(root, "generate", "run", "--project=t2", `--plan=${plan}`, "--mock");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /must be in input\/generation/);
  // a link whose target does not exist (it could create files outside the project) is refused before anything
  const t2gen = path.join(root, "ai-drama", "t2", "input", "generation");
  fs.rmSync(t2gen, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, "nowhere-outside")); // Windows makes a junction only to an existing folder …
  fs.symlinkSync(path.join(root, "nowhere-outside"), t2gen, "junction");
  fs.rmdirSync(path.join(root, "nowhere-outside")); // … then its target goes away: a dangling link
  r = ad(root, "generate", "status", "--project=t2");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /link whose target does not exist/);
  assert.equal(fs.existsSync(path.join(root, "nowhere-outside")), false);
  r = ad(root, "generate", "run", "--project=t1", `--plan=${plan}`, "--mock");
  assert.equal(r.code, 0, r.out);
  assert.match(ad(root, "generate", "status", "--project=t1").out, /2 done \(est\. \$0\)/);
  assert.ok(fs.existsSync(path.join(proj, "assets", "clips", "S02-take1.mp4")));
  assert.equal(ad(root, "generate", "run", "--project=t1", `--plan=${plan}`, "--mock").code, 1, "one run per approval");
  const ledger = JSON.parse(fs.readFileSync(path.join(proj, "assets", "asset-sources.json"), "utf8"));
  assert.equal(Object.values(ledger)[0].provider, "ai-generated");
  assert.equal(Object.values(ledger)[0].rightsStatus, "unknown");

  // adopt the take: drama.json names it -> voices -> the timeline carries the clip -> a still renders
  const d2 = JSON.parse(fs.readFileSync(path.join(proj, "input", "drama.json"), "utf8"));
  d2.shots[1].clip = "clips/S02-take1.mp4";
  fs.writeFileSync(path.join(proj, "input", "drama.json"), JSON.stringify(d2, null, 2));
  assert.equal(ad(root, "render", "--project=t1", "--stills=S02").code, 1, "stale timeline is refused");
  r = ad(root, "voices", "--project=t1");
  assert.equal(r.code, 0, r.out);
  const tl = JSON.parse(fs.readFileSync(path.join(proj, "audio", "timeline.json"), "utf8"));
  assert.equal(tl.shots[1].clip.src, "clips/S02-take1.mp4");
  r = ad(root, "render", "--project=t1", "--stills=S02,S03");
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readdirSync(path.join(proj, "intermediate", "stills")).filter((f) => f.endsWith(".png")).length, 2);
});
