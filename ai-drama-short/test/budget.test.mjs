// 案件全体の予算（有料生成の合計）の検査。無課金・通信なし：
//  - API キーの環境変数を消し、本物の remotion/.env の中身は渡さない（読もうとしたら空のファイルとして返す）
//  - fetch を差し替え、呼ばれたら失敗させて回数を数える（どの試験でも 0 回であること）
//  - 一時フォルダの projects root だけを使う
import { test } from "node:test";
import assert from "node:assert/strict";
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
for (const n of Object.keys(process.env)) if (/KEY|TOKEN|SECRET/i.test(n) || /^VIDEO_/.test(n)) delete process.env[n];
const realReadFileSync = fs.readFileSync;
let envReads = 0;
fs.readFileSync = function guarded(p, ...rest) {
  if (typeof p === "string" && path.resolve(p).toLowerCase() === REAL_ENV_FILE.toLowerCase()) {
    envReads += 1; // core/projects looks up VIDEO_PROJECTS_ROOT there even with --projects-root: it gets an empty file
    return rest.length ? "" : Buffer.alloc(0);
  }
  return realReadFileSync.call(fs, p, ...rest);
};
let fetchCalls = 0;
globalThis.fetch = async () => {
  fetchCalls += 1;
  throw new Error("test isolation: no network");
};

const { aiDramaShort, loadGeneration, loadBudget } = await import("../scripts/lib/engine.mjs");
const { createPlan, planDigest } = await loadGeneration();
const { committed, budgetCheck, recordBudget, withBudgetLock } = await loadBudget();
const { aiDramaShortFiles } = await import(new URL(`file:///${path.join(REMOTION, "src", "video-types", "ai-drama-short", "projectFiles.mts").replace(/\\/g, "/")}`).href);

const tmpRoots = [];
test.after(() => {
  fs.readFileSync = realReadFileSync;
  for (const r of tmpRoots) fs.rmSync(r, { recursive: true, force: true });
});

/** A projects root with the type's _shared (one paid model enabled for the test) and a project "p". */
function setup() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "ads-budget-"));
  tmpRoots.push(root);
  const typeRoot = path.join(root, "ai-drama-short");
  fs.cpSync(path.join(TYPE, "_shared"), path.join(typeRoot, "_shared"), { recursive: true });
  const modelsFile = path.join(typeRoot, "_shared", "models.json");
  const models = JSON.parse(realReadFileSync(modelsFile, "utf8"));
  models.models["fal-kling-v3-std-i2v"].enabled = true; // only in this temporary copy
  models.models["fal-kling-v3-std-i2v"].priceCheckedAt = new Date().toISOString().slice(0, 10);
  // the amounts below are written for $0.14/s: the test fixes its own price (the catalog's real price may change,
  // e.g. 0.14 -> 0.084 on 2026-12-18)
  models.models["fal-kling-v3-std-i2v"].usdPerUnit = 0.14;
  fs.writeFileSync(modelsFile, JSON.stringify(models, null, 2));
  const files = aiDramaShortFiles("p", root);
  for (const d of [files.generationDir, files.references, path.join(files.project.root, "output")]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(files.project.root, "project.json"), JSON.stringify({ version: 1, type: "ai-drama-short", name: "p", created: "2026-12-16T00:00:00.000Z", status: "active", locked: false, published: false }, null, 2));
  fs.writeFileSync(files.drama, realReadFileSync(path.join(TYPE, "_shared", "drama.example.json"), "utf8"));
  const img = path.join(files.references, "S02-start.png");
  spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x334466:s=720x1280", "-frames:v", "1", img]);
  assert.ok(fs.existsSync(img), "ffmpeg made the test image");
  return { root, files, catalog: models, img };
}

/** A paid plan (3 s × $0.14 = $0.42) written into input/generation/. */
/** shots: [[id, seconds], …] (default one shot S0<n>, 3 s = $0.42 at $0.14/s). */
function paidPlan(s, n, shots = [[`S0${n}`, 3]]) {
  const jobs = shots.map(([id, seconds]) => ({ id, model: "fal-kling-v3-std-i2v", prompt: `test ${n}`, seconds, image: s.img, output: path.join(s.files.clips, `${id}-take1.mp4`) }));
  const plan = createPlan(jobs, s.catalog);
  assert.deepEqual(plan.blockers, []);
  plan.project = "ai-drama-short/p";
  const file = path.join(s.files.generationDir, `plan-test-${n}.json`);
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
  return { plan, file, digest: planDigest(plan) };
}

async function cli(s, ...args) {
  const out = [];
  const log = console.log;
  const err = console.error;
  console.log = (...a) => out.push(a.join(" "));
  console.error = (...a) => out.push(a.join(" "));
  try {
    const code = await aiDramaShort.runAiDramaShortCli([...args, "--project=p", `--projects-root=${s.root}`]);
    return { code, out: out.join("\n") };
  } catch (e) {
    return { code: 1, out: `${out.join("\n")}\n${e.message}` };
  } finally {
    console.log = log;
    console.error = err;
  }
}
const approvals = (s) => fs.readdirSync(s.files.generationDir).filter((n) => n.startsWith("approval-"));
const ledgerLines = (entries) => entries.map((e) => JSON.stringify({ at: "2026-12-16T00:00:00.000Z", ...e })).join("\n") + "\n";

test("approve: a paid plan needs a project budget (set only with the user's note); none → refused, nothing written", async () => {
  const s = setup();
  const a = paidPlan(s, 2);
  const r = await cli(s, "generate", "approve", `--plan=${a.file}`, "--cap-usd=0.5", "--note=ok");
  assert.match(r.out, /cannot approve \(project budget\)[\s\S]*no project budget/);
  assert.deepEqual(approvals(s), []);
  const noNote = await cli(s, "generate", "budget", "--cap-usd=1");
  assert.match(noNote.out, /--note=.* is required/);
  assert.ok(!fs.existsSync(s.files.budget));
  assert.equal(fetchCalls, 0);
});

test("approve: the total of approved plans stays within the budget; raising it is recorded with history; lowering below what is committed is refused", async () => {
  const s = setup();
  assert.equal((await cli(s, "generate", "budget", "--cap-usd=0.5", "--note=ユーザーが 0.5 ドルを承認")).code, 0);
  const a = paidPlan(s, 2);
  const b = paidPlan(s, 3);
  assert.equal((await cli(s, "generate", "approve", `--plan=${a.file}`, "--cap-usd=0.5", "--note=ok")).code, 0);
  const over = await cli(s, "generate", "approve", `--plan=${b.file}`, "--cap-usd=0.5", "--note=ok");
  assert.match(over.out, /over the project budget: \$0\.5 cap, \$0\.5 already committed/);
  assert.equal(approvals(s).length, 1);
  assert.equal((await cli(s, "generate", "budget", "--cap-usd=1", "--note=ユーザーが 1 ドルに増額を承認")).code, 0);
  assert.equal((await cli(s, "generate", "approve", `--plan=${b.file}`, "--cap-usd=0.5", "--note=ok")).code, 0);
  const budget = JSON.parse(realReadFileSync(s.files.budget, "utf8"));
  assert.equal(budget.capUsd, 1);
  assert.deepEqual(budget.history.map((h) => h.capUsd), [0.5, 1]);
  const lower = await cli(s, "generate", "budget", "--cap-usd=0.6", "--note=下げる");
  assert.match(lower.out, /below what is already committed \(\$1\)/);
  const st = await cli(s, "generate", "status");
  assert.match(st.out, /project budget: \$1; done \$0, possibly billed \/ not settled \$0, reserved by approved plans \$1; left \$0/);
  assert.equal(fetchCalls, 0);
});

test("unsettled: a job sent with no result stops new approvals and runs (nothing is sent); its estimate counts against the budget", async () => {
  const s = setup();
  await cli(s, "generate", "budget", "--cap-usd=5", "--note=ok");
  const a = paidPlan(s, 2);
  const b = paidPlan(s, 3);
  assert.equal((await cli(s, "generate", "approve", `--plan=${b.file}`, "--cap-usd=0.5", "--note=ok")).code, 0);
  fs.writeFileSync(s.files.generationLedger, ledgerLines([
    { event: "run-start", planDigest: a.digest, pid: 1, totalUsd: 0.42, capUsd: 0.5, jobs: ["S02"] },
    { event: "job-submit", planDigest: a.digest, id: "S02", provider: "fal", model: "fal-ai/kling-video/v3/standard/image-to-video", usdEstimate: 0.42 },
    { event: "job-sending", planDigest: a.digest, id: "S02" },
  ]));
  const c = committed(s.files);
  assert.equal(c.unsettledUsd, 0.42);
  assert.equal(c.reservedUsd, 0.5, "plan b's approval (a started, so it is not reserved twice)");
  assert.match(c.problems.join(), /not settled/);
  const run = await cli(s, "generate", "run", `--plan=${b.file}`, "--paid");
  assert.match(run.out, /not run \(project budget; nothing was sent\)[\s\S]*not settled/);
  assert.ok(!fs.existsSync(path.join(s.files.clips, "S03-take1.mp4.reserved")));
  assert.equal(fetchCalls, 0);
});

test("committed: done + possibly billed (failed, billed unknown) + reserved (approved, not started; the unsent rest of a started run)", () => {
  const s = setup();
  const a = paidPlan(s, 2); // S02 $0.42
  const b = paidPlan(s, 3, [["S03", 3], ["S04", 5]]); // $0.42 + $0.70
  const c = paidPlan(s, 5); // approved with cap $0.30, never run
  fs.writeFileSync(s.files.generationLedger, ledgerLines([
    { event: "run-start", planDigest: a.digest, pid: 1, totalUsd: 0.42, capUsd: 0.5, jobs: ["S02"] },
    { event: "job-submit", planDigest: a.digest, id: "S02", usdEstimate: 0.42 },
    { event: "job-done", planDigest: a.digest, id: "S02", usdEstimate: 0.42 },
    { event: "run-end", planDigest: a.digest },
    { event: "run-start", planDigest: b.digest, pid: 1, totalUsd: 1.12, capUsd: 1.2, jobs: ["S03", "S04"] },
    { event: "job-submit", planDigest: b.digest, id: "S03", usdEstimate: 0.42 },
    { event: "job-failed", planDigest: b.digest, id: "S03", billed: "unknown", usdEstimate: 0.42 },
    { event: "billing-checked", planDigest: b.digest, id: "S03", note: "checked" },
  ]));
  fs.writeFileSync(path.join(s.files.generationDir, `approval-${c.digest.slice(0, 12)}.json`), JSON.stringify({ planDigest: c.digest, planFile: "input/generation/plan-test-5.json", capUsd: 0.3, approvedBy: "user" }));
  const r = committed(s.files);
  assert.deepEqual(r.problems, []);
  assert.equal(r.doneUsd, 0.42);
  assert.equal(r.unsettledUsd, 0.42, "counted in full even after a person checked it (the real amount is not recorded)");
  assert.equal(r.reservedUsd, 1, "0.70 unsent of plan b + 0.30 of the approved plan c");
  assert.equal(r.committedUsd, 1.84);
  assert.equal(committed(s.files, { excludeDigest: c.digest }).reservedUsd, 0.7);
  fs.writeFileSync(path.join(s.files.generationDir, `approval-${"d".repeat(12)}.json`), "{broken");
  assert.match(committed(s.files).problems.join(), /not valid JSON/);
});

test("lock: two approvals / runs never overlap; a lock left behind is never stolen", async () => {
  const s = setup();
  const order = [];
  const slow = withBudgetLock(s.files, async () => {
    order.push("a-start");
    await new Promise((r) => setTimeout(r, 300));
    order.push("a-end");
  });
  await new Promise((r) => setTimeout(r, 50));
  const second = withBudgetLock(s.files, () => order.push("b"), { waitMs: 5000 });
  await Promise.all([slow, second]);
  assert.deepEqual(order, ["a-start", "a-end", "b"]);
  const lock = path.join(s.files.generationDir, "budget.lock");
  assert.ok(!fs.existsSync(lock));
  fs.writeFileSync(lock, "{}\n");
  await assert.rejects(withBudgetLock(s.files, () => 1, { waitMs: 200 }), /budget\.lock is held/);
  assert.ok(fs.existsSync(lock), "not removed by the waiting side");
});

test("budget check: no budget, broken budget file, and over-the-cap are all refusals", () => {
  const s = setup();
  assert.equal(budgetCheck(s.files, { plan: {}, reserveUsd: 0.1 }).ok, false);
  fs.writeFileSync(s.files.budget, JSON.stringify({ capUsd: 1 }));
  assert.throws(() => budgetCheck(s.files, { plan: {}, reserveUsd: 0.1 }), /not a valid budget/);
  fs.writeFileSync(s.files.budget, JSON.stringify({ capUsd: 1, approvedBy: "user" }));
  assert.equal(budgetCheck(s.files, { plan: {}, reserveUsd: 1 }).ok, true);
  assert.equal(budgetCheck(s.files, { plan: {}, reserveUsd: 1.01 }).ok, false);
});

test("mock plans need no budget (free, no network)", async () => {
  const s = setup();
  const jobs = [{ id: "S02", model: "mock-i2v-720", prompt: "x", seconds: 1, image: s.img, output: path.join(s.files.clips, "S02-take1.mp4") }];
  const plan = createPlan(jobs, s.catalog);
  const file = path.join(s.files.generationDir, "plan-mock.json");
  fs.writeFileSync(file, JSON.stringify(plan, null, 2));
  assert.equal((await cli(s, "generate", "approve", `--plan=${file}`, "--cap-usd=0", "--note=ok")).code, 0);
  const r = await cli(s, "generate", "run", `--plan=${file}`, "--mock");
  assert.equal(r.code, 0, r.out);
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path.join(s.files.clips, "S02-take1.mp4")], { encoding: "utf8" });
  assert.equal(probe.stdout.trim(), "720,1280");
});


// ------------------------------------------------------------------ Codex review 2026-12-16 (each finding has a test)

test("review #1: a job sent before a crash keeps its full estimate after billing-checked (it is not counted as $0)", () => {
  const s = setup();
  const p = paidPlan(s, 2, [["S02", 5]]); // $0.70
  fs.writeFileSync(s.files.generationLedger, ledgerLines([
    { event: "run-start", planDigest: p.digest, pid: 1, totalUsd: 0.7, capUsd: 0.7, jobs: ["S02"] },
    { event: "job-submit", planDigest: p.digest, id: "S02", usdEstimate: 0.7 },
    { event: "job-sending", planDigest: p.digest, id: "S02" },
    { event: "billing-checked", planDigest: p.digest, id: "S02", checkedBy: "user", note: "billed on the dashboard" },
  ]));
  const c = committed(s.files);
  assert.deepEqual(c.problems, [], "settled by the person: no longer blocking");
  assert.equal(c.unsettledUsd, 0.7, "but still counted in full");
  assert.equal(c.reservedUsd, 0, "and not twice (the sent part is not reserved again)");
  assert.equal(c.committedUsd, 0.7);
});

test("review #2: ledger amounts must be finite, non-negative and match their plan; a missing plan is refused too (never counted lower)", () => {
  for (const bad of ["invalid", -1, null, undefined, Number.POSITIVE_INFINITY]) {
    const s = setup();
    const p = paidPlan(s, 2);
    const done = { event: "job-done", planDigest: p.digest, id: "S02" };
    if (bad !== undefined) done.usdEstimate = bad;
    fs.writeFileSync(s.files.generationLedger, ledgerLines([{ event: "run-start", planDigest: p.digest, pid: 1, totalUsd: 0.42, capUsd: 0.5, jobs: ["S02"] }, done, { event: "run-end", planDigest: p.digest }]));
    assert.match(committed(s.files).problems.join(), /no valid usdEstimate/, String(bad));
    fs.writeFileSync(s.files.budget, JSON.stringify({ capUsd: 100, approvedBy: "user" }));
    assert.equal(budgetCheck(s.files, { plan: {}, reserveUsd: 0.1 }).ok, false, String(bad));
  }
  // every amount changed to the same wrong value (e.g. all 0): refused against the plan
  const s = setup();
  const p = paidPlan(s, 2, [["S02", 5]]);
  fs.writeFileSync(s.files.generationLedger, ledgerLines([
    { event: "run-start", planDigest: p.digest, pid: 1, totalUsd: 0, capUsd: 0.7, jobs: ["S02"] },
    { event: "job-submit", planDigest: p.digest, id: "S02", usdEstimate: 0 },
    { event: "job-done", planDigest: p.digest, id: "S02", usdEstimate: 0 },
    { event: "run-end", planDigest: p.digest },
  ]));
  const c = committed(s.files);
  assert.match(c.problems.join("\n"), /run-start totalUsd 0 differs from its plan \(0\.7\)/);
  assert.match(c.problems.join("\n"), /job-done of S02 says \$0, its plan says \$0\.7/);
  assert.equal(c.doneUsd, 0.7, "the plan's amount is used for the count");
  // a ledger run whose plan file is missing
  fs.rmSync(p.file);
  assert.match(committed(s.files).problems.join(), /no plan file for plan/);
  assert.throws(() => recordBudget(s.files, { capUsd: 10, note: "x" }), /cannot be set now/);
});

test("review #3: a plan made outside estimate with a landscape start image is refused on approve and on run (nothing sent)", async () => {
  const s = setup();
  await cli(s, "generate", "budget", "--cap-usd=5", "--note=ok");
  const land = path.join(s.files.references, "land.png");
  spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x334466:s=1280x720", "-frames:v", "1", land]);
  const jobs = [{ id: "S02", model: "fal-kling-v3-std-i2v", prompt: "x", seconds: 3, image: land, output: path.join(s.files.clips, "S02-take1.mp4") }];
  const plan = createPlan(jobs, s.catalog);
  const file = path.join(s.files.generationDir, "plan-direct.json");
  fs.writeFileSync(file, JSON.stringify(plan, null, 2));
  const ap = await cli(s, "generate", "approve", `--plan=${file}`, "--cap-usd=0.5", "--note=ok");
  assert.match(ap.out, /not a vertical plan[\s\S]*1280x720, not 9:16/);
  assert.deepEqual(approvals(s), []);
  // even with an approval file written by hand, run refuses before anything is sent
  fs.writeFileSync(path.join(s.files.generationDir, `approval-${planDigest(plan).slice(0, 12)}.json`), JSON.stringify({ planDigest: planDigest(plan), planFile: "input/generation/plan-direct.json", capUsd: 0.5, approvedBy: "user", approvedAt: new Date().toISOString(), note: "x" }));
  const run = await cli(s, "generate", "run", `--plan=${file}`, "--paid");
  assert.match(run.out, /not a vertical plan/);
  assert.ok(!fs.existsSync(s.files.generationLedger) || !realReadFileSync(s.files.generationLedger, "utf8").includes("job-sending"));
  assert.equal(fetchCalls, 0);
});

test("review #7: --cap-usd must be written out (a bare flag or an empty value is not $1 / $0)", async () => {
  const s = setup();
  for (const arg of ["--cap-usd", "--cap-usd=", "--cap-usd=abc"]) {
    const b = await cli(s, "generate", "budget", arg, "--note=ok");
    assert.match(b.out, /--cap-usd=<USD> is required/, arg);
  }
  assert.ok(!fs.existsSync(s.files.budget));
  await cli(s, "generate", "budget", "--cap-usd=5", "--note=ok");
  const a = paidPlan(s, 2);
  for (const arg of ["--cap-usd", "--cap-usd="]) {
    const r = await cli(s, "generate", "approve", `--plan=${a.file}`, arg, "--note=ok");
    assert.match(r.out, /--cap-usd=<USD> is required/, arg);
  }
  assert.deepEqual(approvals(s), []);
});

test("review #9: a note that looks like a key is refused (budget and approve); nothing is recorded or echoed", async () => {
  const s = setup();
  const fake = "r8_" + "Z".repeat(30); // built at run time; not a real token
  const b = await cli(s, "generate", "budget", "--cap-usd=5", `--note=ok ${fake}`);
  assert.match(b.out, /looks like it contains a key/);
  assert.ok(!b.out.includes(fake));
  assert.ok(!fs.existsSync(s.files.budget));
  await cli(s, "generate", "budget", "--cap-usd=5", "--note=ok");
  const a = paidPlan(s, 2);
  const r = await cli(s, "generate", "approve", `--plan=${a.file}`, "--cap-usd=0.5", `--note=FAL_KEY=abcdefghijklmnop`);
  assert.match(r.out, /looks like it contains a key/);
  assert.deepEqual(approvals(s), []);
});

test("review #10: an approved free (mock-only) plan reserves nothing; a paid one reserves its cap", async () => {
  const s = setup();
  await cli(s, "generate", "budget", "--cap-usd=1", "--note=ok");
  const jobs = [{ id: "S02", model: "mock-i2v-720", prompt: "x", seconds: 1, image: s.img, output: path.join(s.files.clips, "S02-take1.mp4") }];
  const plan = createPlan(jobs, s.catalog);
  const file = path.join(s.files.generationDir, "plan-mock10.json");
  fs.writeFileSync(file, JSON.stringify(plan, null, 2));
  assert.equal((await cli(s, "generate", "approve", `--plan=${file}`, "--cap-usd=10", "--note=ok")).code, 0);
  assert.equal(committed(s.files, { catalog: s.catalog }).reservedUsd, 0);
  assert.equal(committed(s.files).reservedUsd, 10, "without the catalog it cannot tell: counted (safe side)");
  const a = paidPlan(s, 3);
  assert.equal((await cli(s, "generate", "approve", `--plan=${a.file}`, "--cap-usd=0.5", "--note=ok")).code, 0, "the mock approval does not use up the budget");
  assert.equal(committed(s.files, { catalog: s.catalog }).reservedUsd, 0.5);
});

test("review #10 (budget): the budget can be set below the cap of an approved free plan (free plans reserve nothing there either)", async () => {
  const s = setup();
  const jobs = [{ id: "S02", model: "mock-i2v-720", prompt: "x", seconds: 1, image: s.img, output: path.join(s.files.clips, "S02-take1.mp4") }];
  const file = path.join(s.files.generationDir, "plan-mock10b.json");
  fs.writeFileSync(file, JSON.stringify(createPlan(jobs, s.catalog), null, 2));
  assert.equal((await cli(s, "generate", "approve", `--plan=${file}`, "--cap-usd=10", "--note=ok")).code, 0);
  const r = await cli(s, "generate", "budget", "--cap-usd=1", "--note=ok");
  assert.equal(r.code, 0, r.out);
});

test("plan file name: only input/generation/plan-*.json can be approved or run (the budget checks the ledger against these files)", async () => {
  const s = setup();
  await cli(s, "generate", "budget", "--cap-usd=5", "--note=ok");
  const p = paidPlan(s, 2);
  const other = path.join(s.files.generationDir, "custom.json");
  fs.copyFileSync(p.file, other);
  for (const sub of ["approve", "run"]) {
    const r = await cli(s, "generate", sub, `--plan=${other}`, "--cap-usd=0.5", "--note=ok");
    assert.equal(r.code, 1, sub);
    assert.match(r.out, /the plan must be input\/generation\/plan-\*\.json/, sub);
  }
  // a file named PLAN-X.JSON given as plan-x.json (the same file on Windows / macOS): refused
  const upper = path.join(s.files.generationDir, "PLAN-UPPER.JSON");
  fs.copyFileSync(p.file, upper);
  const lowerName = path.join(s.files.generationDir, "plan-upper.json");
  if (fs.existsSync(lowerName) && fs.readdirSync(s.files.generationDir).includes("PLAN-UPPER.JSON")) {
    const r = await cli(s, "generate", "approve", `--plan=${lowerName}`, "--cap-usd=0.5", "--note=ok");
    assert.equal(r.code, 1);
    assert.match(r.out, /the plan must be input\/generation\/plan-\*\.json/);
  }
  fs.rmSync(upper);
  assert.deepEqual(fs.readdirSync(s.files.generationDir).filter((n) => n.startsWith("approval-")), [], "nothing recorded");
  assert.equal((await cli(s, "generate", "approve", `--plan=${p.file}`, "--cap-usd=0.5", "--note=ok")).code, 0, "the same plan under its plan-*.json name is fine");
  assert.equal(fetchCalls, 0);
});

/** A directory link (junction on Windows, symlink elsewhere). */
const dirLink = (target, at) => fs.symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");

test("review #4 / #8: a symlink / junction on the way (references/, series sub-folder) is refused; nothing is written outside", async () => {
  const s = setup();
  const outside = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "ads-outside-"));
  tmpRoots.push(outside);
  // import-image into references/ that is a junction to a folder outside the project
  fs.rmSync(s.files.references, { recursive: true });
  dirLink(outside, s.files.references);
  const src = path.join(outside, "..", `${path.basename(outside)}-v.png`);
  spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x334466:s=720x1280", "-frames:v", "1", src]);
  tmpRoots.push(src);
  const r = await cli(s, "import-image", `--file=${src}`, "--as=S02-start.png", "--source=test");
  assert.match(r.out, /symlink\/junction \(refused\)/);
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.rmSync(s.files.references); // the link only
  fs.mkdirSync(s.files.references);
  // series-sync: a sub-folder of the series that is a junction
  const seriesDir = path.join(s.root, "ai-drama-short", "_shared", "series", "example-series");
  const imgs = path.join(outside, "imgs");
  fs.mkdirSync(imgs);
  fs.copyFileSync(src, path.join(imgs, "a.png"));
  dirLink(imgs, path.join(seriesDir, "images"));
  const sj = JSON.parse(realReadFileSync(path.join(seriesDir, "series.json"), "utf8"));
  sj.references = { a: ["images/a.png"] };
  fs.writeFileSync(path.join(seriesDir, "series.json"), JSON.stringify(sj));
  const sync = await cli(s, "series-sync");
  assert.match(sync.out, /symlink\/junction \(refused\)/);
  assert.ok(!fs.existsSync(path.join(s.files.references, "series")));
});

test("review #9: billing-checked notes and signed URLs are checked too", async () => {
  const s = setup();
  await cli(s, "generate", "budget", "--cap-usd=5", "--note=ok");
  const r = await cli(s, "generate", "budget", "--cap-usd=6", "--note=see https://example.com/v.mp4?X-Amz-Signature=abc123");
  assert.match(r.out, /looks like it contains a key \/ token \/ signed URL/);
  const b = await cli(s, "generate", "billing-checked", `--plan-digest=${"a".repeat(12)}`, "--shot=S02", "--note=FAL_KEY=abcdefghijklmnop");
  assert.match(b.out, /looks like it contains a key/);
});

test("review #9: import-image refuses a --source / --prompt that looks like a key", async () => {
  const s = setup();
  const r = await cli(s, "import-image", `--file=${s.img}`, "--as=x.png", "--source=test", "--prompt=Authorization: Bearer abcdefghijklmnopqrstuvwx");
  assert.match(r.out, /--prompt looks like it contains a key/);
  assert.ok(!fs.existsSync(path.join(s.files.references, "x.png")));
});

test("accumulation: completed paid runs add up; unsettled and reserved amounts are protected; a plan over the rest is refused", async () => {
  const s = setup();
  const a = paidPlan(s, 2); // $0.42
  const b = paidPlan(s, 3, [["S03", 5]]); // $0.70
  const lines = [];
  for (const p of [a, b]) {
    const id = p.plan.jobs[0].id;
    const usd = p.plan.estimate.totalUsd;
    lines.push(
      { event: "run-start", planDigest: p.digest, pid: 1, totalUsd: usd, capUsd: usd, jobs: [id] },
      { event: "job-submit", planDigest: p.digest, id, usdEstimate: usd },
      { event: "job-done", planDigest: p.digest, id, usdEstimate: usd },
      { event: "run-end", planDigest: p.digest },
    );
  }
  fs.writeFileSync(s.files.generationLedger, ledgerLines(lines));
  assert.equal((await cli(s, "generate", "budget", "--cap-usd=1.5", "--note=ok")).code, 0);
  assert.equal(committed(s.files).doneUsd, 1.12, "0.42 + 0.70 done");
  const c = paidPlan(s, 4); // $0.42
  const over = await cli(s, "generate", "approve", `--plan=${c.file}`, "--cap-usd=0.42", "--note=ok");
  assert.match(over.out, /over the project budget: \$1\.5 cap, \$1\.12 already committed \(done \$1\.12/);
  assert.equal((await cli(s, "generate", "budget", "--cap-usd=2", "--note=増額")).code, 0);
  assert.equal((await cli(s, "generate", "approve", `--plan=${c.file}`, "--cap-usd=0.42", "--note=ok")).code, 0);
  // c starts and its job is sent, then the process stops: possibly billed, still counted after it is checked
  fs.appendFileSync(s.files.generationLedger, ledgerLines([
    { event: "run-start", planDigest: c.digest, pid: 1, totalUsd: 0.42, capUsd: 0.42, jobs: ["S04"] },
    { event: "job-submit", planDigest: c.digest, id: "S04", usdEstimate: 0.42 },
    { event: "job-sending", planDigest: c.digest, id: "S04" },
  ]));
  const d = paidPlan(s, 5);
  const blocked = await cli(s, "generate", "approve", `--plan=${d.file}`, "--cap-usd=0.42", "--note=ok");
  assert.match(blocked.out, /not checked yet|not settled/); // core/generation stops it first, the budget would too
  assert.equal(blocked.code, 1);
  fs.appendFileSync(s.files.generationLedger, ledgerLines([{ event: "billing-checked", planDigest: c.digest, id: "S04", checkedBy: "user", note: "checked" }]));
  const after = committed(s.files);
  assert.deepEqual([after.doneUsd, after.unsettledUsd, after.reservedUsd, after.committedUsd], [1.12, 0.42, 0, 1.54]);
  const left = await cli(s, "generate", "approve", `--plan=${d.file}`, "--cap-usd=0.5", "--note=ok");
  assert.match(left.out, /over the project budget: \$2 cap, \$1\.54 already committed/);
  assert.equal((await cli(s, "generate", "approve", `--plan=${d.file}`, "--cap-usd=0.42", "--note=ok")).code, 0, "1.54 + 0.42 = 1.96 ≤ 2");
  assert.equal(fetchCalls, 0);
});

test("isolation: no network call; the real remotion/.env content was never handed to the code", () => {
  assert.equal(fetchCalls, 0);
  assert.ok(envReads >= 0); // every read of it got an empty file (see the guard)
  assert.equal(process.env.FAL_KEY, undefined);
});
