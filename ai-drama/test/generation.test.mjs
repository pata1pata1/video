// core/generation の関所（見積もり→承認→1回だけ実行→記録）と、各サービスへの要求の形を、通信なし・無課金で確かめる。
// fal・Replicate は偽の fetch で呼び、実際の API には一切つながない。キーは偽の値（"test-key-123456"）だけ。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadGeneration } from "../scripts/lib/engine.mjs";

const g = await loadGeneration();
// Every folder made here is removed when the tests end, passed or failed (they were left in the temp folder).
const made = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ad-gen-"));
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
const NOW = new Date("2026-12-15T12:00:00Z");
const KEY = "test-key-123456";

const catalog = () => ({
  models: {
    "mock-i2v": { provider: "mock", model: "local-ffmpeg", kind: "i2v", unit: "second", inputs: ["prompt"], fieldMap: {} },
    "paid-i2v": {
      provider: "fal", model: "fal-ai/kling-video/v3/pro/image-to-video", kind: "i2v", unit: "second", usdPerUnit: 0.112,
      priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: "2026-12-15", enabled: true,
      inputs: ["prompt", "image"], fieldMap: { prompt: "prompt", image: "start_image_url", seconds: "duration" }, secondsAsString: true,
      secondsOptions: [5, 10], fixed: { generate_audio: false }, allowedParams: ["negative_prompt"],
    },
    "paid-s2v": {
      provider: "replicate", model: "wan-video/wan-2.2-s2v", kind: "s2v", unit: "second", usdPerUnit: 0.05,
      priceStatus: "official", priceSource: "https://replicate.com/x", priceCheckedAt: "2026-12-15", enabled: true,
      inputs: ["prompt", "image", "audio"], fieldMap: { prompt: "prompt", image: "image", audio: "audio" },
    },
    "unverified": { provider: "replicate", model: "x/y", kind: "s2v", unit: "second", usdPerUnit: null, priceStatus: "unverified", enabled: false, inputs: [] },
  },
});

function pngFile(dir, name = "ref.png") {
  const f = path.join(dir, name);
  fs.writeFileSync(f, Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"));
  return f;
}
const approve = (plan, capUsd = 1) => ({ planDigest: plan.digest, capUsd, approvedBy: "user", approvedAt: NOW.toISOString() });
// 5000 bytes that start like an MP4 ("....ftyp") but hold no video
const fakeMp4 = () => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(4988, 1)]);
// a real, playable 1 s MP4 made by the free mock provider (local ffmpeg)
async function realMp4() {
  const d = tmp();
  const cat = catalog();
  const out = path.join(d, "m.mp4");
  const plan = g.createPlan([{ id: "M", model: "mock-i2v", prompt: "p", seconds: 1, output: out }], cat, { now: NOW });
  await g.runApprovedPlan(plan, approve(plan, 0), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW });
  return fs.readFileSync(out);
}
const ledgerLine = (e) => `${JSON.stringify({ at: "2026-12-15T10:00:00.000Z", ...e })}\n`;
// Node's own notices ("(node:123) ExperimentalWarning …" and its "(Use `node --trace-warnings …`)" hint) are not errors
const stderrWithoutNodeNotices = (s) => s.split(/\r?\n/).filter((l) => l.trim() && !/^\(node:\d+\) \w*Warning\b/.test(l) && !/^\(Use `node --trace-warnings/.test(l)).join("\n");

/** Runs a free fake-provider job in a separate node process at `startAt`; returns { out, err, code }. */
async function runInChild(dir, startAt, planFile, behaviour) {
  const { spawn } = await import("node:child_process");
  const { pathToFileURL } = await import("node:url");
  const engine = pathToFileURL(path.resolve(import.meta.dirname, "..", "scripts", "lib", "engine.mjs")).href;
  const child = `
    import fs from "node:fs";
    const { loadGeneration } = await import(${JSON.stringify(engine)});
    const g = await loadGeneration();
    const [dir, startAt, planFile, behaviour] = process.argv.slice(1);
    const { plan, approval, catalog } = JSON.parse(fs.readFileSync(planFile, "utf8"));
    const fake = { run: async (job, m, ctx) => {
      ctx.sending();
      fs.appendFileSync(dir + "/sends.txt", process.pid + "\\n");
      await new Promise((r) => setTimeout(r, 300));
      if (behaviour === "no-answer") throw new Error("socket hang up");
      fs.writeFileSync(job.output, Buffer.alloc(2000));
      return { requestId: "x" };
    } };
    while (Date.now() < Number(startAt)) {}
    try {
      const r = await g.runApprovedPlan(plan, approval, { catalog, ledgerFile: dir + "/l.jsonl", now: new Date("2026-12-15T12:00:00Z"), allowPaid: true, providers: { fake } });
      console.log(r.ok ? "RAN" : "RAN-FAILED " + r.failed.billed + " :: " + r.failed.error.split("\\n")[0]);
    } catch (e) {
      console.log("REFUSED " + (e.code ?? "no-code") + " " + e.message.split("\\n")[0]);
    }
  `;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", child, dir, startAt, planFile, behaviour], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (err += b));
    p.on("close", (code) => resolve({ out: out.trim(), err, code }));
  });
}

function fakeResponse(body, { status = 200, type = "application/json" } = {}) {
  return {
    ok: status < 400, status,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? type : null) },
    json: async () => body,
    arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))),
  };
}

test("estimate: unverified / disabled / stale prices, missing inputs, bad params and existing outputs block the plan", () => {
  const d = tmp();
  const exists = path.join(d, "exists.mp4");
  fs.writeFileSync(exists, "x");
  const cat = catalog();
  const plan = g.createPlan([
    { id: "A", model: "unverified", seconds: 3, output: path.join(d, "a.mp4") },
    { id: "B", model: "paid-i2v", prompt: "p", seconds: 5, output: path.join(d, "b.mp4") }, // image missing
    { id: "C", model: "paid-i2v", prompt: "p", image: pngFile(d), seconds: 7, output: path.join(d, "c.mp4") }, // 7 not allowed
    { id: "D", model: "mock-i2v", prompt: "p", seconds: 2, output: exists },
    { id: "E", model: "nope", seconds: 1, output: path.join(d, "e.mp4") },
    { id: "G", model: "paid-i2v", prompt: "p", image: pngFile(d), seconds: 5, output: path.join(d, "g.mp4"), params: { generate_audio: true, seed: 1 } },
    { id: "H", model: "mock-i2v", prompt: "p", seconds: 1, output: path.join(d, "G.mp4") }, // same output as G on Windows / macOS
  ], cat, { now: NOW });
  const b = plan.blockers.join("\n");
  assert.match(b, /A: unverified is disabled/);
  assert.match(b, /A: unverified has no price confirmed/);
  assert.match(b, /B: paid-i2v needs image/);
  assert.match(b, /C: paid-i2v accepts seconds 5\/10/);
  assert.match(b, /D: output already exists/);
  assert.match(b, /E: unknown model/);
  assert.match(b, /G: parameter generate_audio is not allowed/);
  assert.match(b, /G: parameter generate_audio is fixed/);
  assert.match(b, /G: parameter seed is not allowed/);
  assert.match(b, /H: output used by two jobs/);
  const stale = g.createPlan([{ id: "F", model: "paid-i2v", prompt: "p", image: pngFile(d), seconds: 5, output: path.join(d, "f.mp4") }], cat, { now: new Date("2027-02-01T00:00:00Z") });
  assert.match(stale.blockers.join(), /more than 30 days ago/);
});

test("estimate: price = units x unit price; mock is free; inputs are hashed", () => {
  const d = tmp();
  const plan = g.createPlan([
    { id: "A", model: "paid-i2v", prompt: "p", image: pngFile(d), seconds: 5, output: path.join(d, "a.mp4") },
    { id: "B", model: "mock-i2v", prompt: "p", seconds: 4, output: path.join(d, "b.mp4") },
  ], catalog(), { now: NOW });
  assert.deepEqual(plan.blockers, []);
  assert.equal(plan.estimate.items[0].usd, 0.56);
  assert.equal(plan.estimate.items[1].usd, 0);
  assert.equal(plan.estimate.totalUsd, 0.56);
  assert.match(plan.estimate.items[0].inputHashes.image, /^[0-9a-f]{64}$/);
  assert.equal(plan.digest, g.planDigest(plan));
});

test("approval: digest, cap, approvedBy, one run per approval, and a re-check against the current catalog and files", () => {
  const d = tmp();
  const cat = catalog();
  const image = pngFile(d);
  const plan = g.createPlan([{ id: "A", model: "paid-i2v", prompt: "p", image, seconds: 10, output: path.join(d, "a.mp4") }], cat, { now: NOW });
  const ok = approve(plan, 2);
  const opts = { catalog: cat, now: NOW };
  assert.equal(g.checkApproval(plan, ok, [], opts).ok, true);
  assert.match(g.checkApproval(plan, ok, []).problems.join(), /no model catalog/);
  assert.match(g.checkApproval(plan, { ...ok, capUsd: 1 }, [], opts).problems.join(), /above the approved cap/);
  assert.match(g.checkApproval(plan, { ...ok, approvedBy: "claude" }, [], opts).problems.join(), /approvedBy/);
  assert.match(g.checkApproval(plan, null, [], opts).problems.join(), /no approval/);
  const edited = { ...plan, jobs: [{ ...plan.jobs[0], seconds: 5 }] };
  assert.match(g.checkApproval(edited, ok, [], opts).problems.join(), /digest mismatch/);
  assert.match(g.checkApproval(plan, ok, [{ event: "run-start", planDigest: plan.digest }], opts).problems.join(), /already ran once/);
  // blockers removed from the file by hand: the re-check still finds them
  const disabled = catalog();
  disabled.models["paid-i2v"].enabled = false;
  assert.match(g.checkApproval(plan, ok, [], { catalog: disabled, now: NOW }).problems.join(), /disabled/);
  // a price changed after the approval
  const pricier = catalog();
  pricier.models["paid-i2v"].usdPerUnit = 0.2;
  assert.match(g.checkApproval(plan, ok, [], { catalog: pricier, now: NOW }).problems.join(), /changed since the estimate/);
  // the price check got old after the approval
  assert.match(g.checkApproval(plan, ok, [], { catalog: cat, now: new Date("2027-02-01T00:00:00Z") }).problems.join(), /more than 30 days ago/);
  // the input image was replaced after the approval
  fs.writeFileSync(image, Buffer.concat([fs.readFileSync(image), Buffer.from([0])]));
  assert.match(g.checkApproval(plan, ok, [], opts).problems.join(), /changed since the estimate/);
});

test("run: mock provider makes the clip, the ledger records it, a second run is refused by the marker", async () => {
  const d = tmp();
  const cat = catalog();
  const out = path.join(d, "clips", "S01-take1.mp4");
  const plan = g.createPlan([{ id: "S01", model: "mock-i2v", prompt: "p", seconds: 1, output: out }], cat, { now: NOW });
  const ledgerFile = path.join(d, "ledger.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan, 0), { catalog: cat, ledgerFile, now: NOW, mockOnly: true });
  assert.equal(r.ok, true);
  assert.ok(fs.statSync(out).size > 1000);
  assert.equal(fs.existsSync(`${out}.reserved`), false);
  assert.deepEqual(g.readLedger(ledgerFile).map((e) => e.event), ["run-start", "job-submit", "job-done", "run-end"]);
  await assert.rejects(g.runApprovedPlan(plan, approve(plan, 0), { catalog: cat, ledgerFile, now: NOW }), /already ran once/);
  // even with the ledger gone, the marker stops a second run
  fs.rmSync(ledgerFile);
  fs.rmSync(out);
  await assert.rejects(g.runApprovedPlan(plan, approve(plan, 0), { catalog: cat, ledgerFile, now: NOW }), /already ran once/);
});

test("run: two processes started together send the plan once", async () => {
  const d = tmp();
  const cat = catalog();
  let sends = 0;
  const slow = { run: async (job) => { sends++; await new Promise((r) => setTimeout(r, 30)); fs.writeFileSync(job.output, Buffer.alloc(2000)); return { requestId: "x" }; } };
  cat.models.f = { ...cat.models["paid-i2v"], provider: "fake", inputs: [], fieldMap: {}, secondsOptions: undefined };
  const plan = g.createPlan([{ id: "A", model: "f", seconds: 1, output: path.join(d, "a.mp4") }], cat, { now: NOW });
  const ctx = { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, providers: { fake: slow } };
  const results = await Promise.allSettled([g.runApprovedPlan(plan, approve(plan), ctx), g.runApprovedPlan(plan, approve(plan), ctx)]);
  assert.equal(sends, 1);
  assert.equal(results.filter((x) => x.status === "rejected").length, 1);
  assert.match(String(results.find((x) => x.status === "rejected").reason), /running or already ran|already ran once|reserve/);
});

test("run: two separate node processes started together send the plan once", async () => {
  const d = tmp();
  const { spawn } = await import("node:child_process");
  const { pathToFileURL } = await import("node:url");
  const engine = pathToFileURL(path.resolve(import.meta.dirname, "..", "scripts", "lib", "engine.mjs")).href;
  const cat = catalog();
  cat.models.f = { ...cat.models["paid-i2v"], provider: "fake", inputs: [], fieldMap: {}, secondsOptions: undefined };
  const plan = g.createPlan([{ id: "A", model: "f", seconds: 1, output: path.join(d, "a.mp4") }], cat, { now: NOW });
  fs.writeFileSync(path.join(d, "plan.json"), JSON.stringify({ plan, approval: approve(plan), catalog: cat }));
  // each child: wait for the same start time, then run; the free fake provider appends one line per "send"
  const child = `
    import fs from "node:fs";
    const { loadGeneration } = await import(${JSON.stringify(engine)});
    const g = await loadGeneration();
    const { plan, approval, catalog } = JSON.parse(fs.readFileSync(process.argv[1] + "/plan.json", "utf8"));
    const fake = { run: async (job) => { fs.appendFileSync(process.argv[1] + "/sends.txt", process.pid + "\\n"); await new Promise((r) => setTimeout(r, 200)); fs.writeFileSync(job.output, Buffer.alloc(2000)); return { requestId: "x" }; } };
    while (Date.now() < Number(process.argv[2])) {}
    try {
      await g.runApprovedPlan(plan, approval, { catalog, ledgerFile: process.argv[1] + "/l.jsonl", now: new Date("2026-12-15T12:00:00Z"), allowPaid: true, providers: { fake } });
      console.log("RAN");
    } catch (e) {
      // only the refusal codes the guard gives for this race count; anything else is an error (exit 1)
      if (["GENERATION_RESERVED", "GENERATION_ALREADY_RAN"].includes(e.code)) console.log("REFUSED " + e.code);
      else { console.log("ERROR " + e.code + " " + e.message); process.exitCode = 1; }
    }
  `;
  const startAt = String(Date.now() + 1500);
  const runChild = () => new Promise((resolve) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", child, d, startAt], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (err += b));
    p.on("close", (code) => resolve({ out: out.trim(), err, code }));
  });
  const results = await Promise.all([runChild(), runChild()]);
  const outs = results.map((r) => `${r.code} ${r.out} ${r.err}`);
  assert.deepEqual(results.map((r) => r.code), [0, 0], outs.join(" | "));
  assert.deepEqual(results.map((r) => stderrWithoutNodeNotices(r.err)), ["", ""], outs.join(" | "));
  assert.equal(fs.readFileSync(path.join(d, "sends.txt"), "utf8").trim().split("\n").length, 1, outs.join(" | "));
  assert.equal(results.filter((r) => r.out === "RAN").length, 1, outs.join(" | "));
  assert.equal(results.filter((r) => r.out.startsWith("REFUSED")).length, 1, outs.join(" | "));
});

test("unsettled: a run that stopped after sending blocks every new paid approval and send until the user's check is recorded", async () => {
  const d = tmp();
  const cat = catalog();
  const ledgerFile = path.join(d, "l.jsonl");
  // a crashed run: job-sending was written, then nothing (no accepted / done / failed)
  fs.writeFileSync(ledgerFile, ledgerLine({ event: "run-start", planDigest: "a".repeat(64) }) + ledgerLine({ event: "job-sending", planDigest: "a".repeat(64), id: "S09", provider: "fal", model: "x" }));
  const open = g.unsettledJobs(g.readLedger(ledgerFile));
  assert.equal(open.length, 1);
  assert.equal(open[0].state, "sent, no result recorded");
  let sends = 0;
  const fetchImpl = async () => { sends++; throw new Error("must not be called"); };
  const plan = g.createPlan([{ id: "S10", model: "paid-i2v", prompt: "p", image: pngFile(d), seconds: 5, output: path.join(d, "o.mp4") }], cat, { now: NOW });
  assert.match(g.checkApproval(plan, approve(plan), g.readLedger(ledgerFile), { catalog: cat, now: NOW }).problems.join(), /not checked yet/);
  await assert.rejects(g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY }), /not checked yet/);
  assert.equal(sends, 0);
  // a free mock plan is not blocked
  const mock = g.createPlan([{ id: "M", model: "mock-i2v", prompt: "p", seconds: 1, output: path.join(d, "m.mp4") }], cat, { now: NOW });
  assert.equal(g.checkApproval(mock, approve(mock, 0), g.readLedger(ledgerFile), { catalog: cat, now: NOW }).ok, true);
  // the user's check is recorded (needs a note and a real unsettled job) -> settled
  assert.throws(() => g.recordBillingChecked(ledgerFile, { planDigest: "a".repeat(12), id: "S09", note: "" }), /note/);
  assert.throws(() => g.recordBillingChecked(ledgerFile, { planDigest: "b".repeat(12), id: "S09", note: "x" }), /no single unsettled job/);
  g.recordBillingChecked(ledgerFile, { planDigest: "a".repeat(12), id: "S09", note: "fal dashboard: not charged, no result" });
  assert.deepEqual(g.unsettledJobs(g.readLedger(ledgerFile)), []);
  assert.equal(g.checkApproval(plan, approve(plan), g.readLedger(ledgerFile), { catalog: cat, now: NOW }).ok, true);
});

test("unsettled: plan B approved before plan A failed after sending is refused before anything is sent", async () => {
  const d = tmp();
  const cat = catalog();
  const ledgerFile = path.join(d, "l.jsonl");
  let posts = 0;
  const fetchImpl = async (url, init = {}) => {
    if (init.method === "POST") {
      posts++;
      throw new Error("socket hang up"); // sent, no answer
    }
    throw new Error("unexpected");
  };
  const job = (out) => [{ id: "S09", model: "paid-i2v", prompt: "mug", image: pngFile(d), seconds: 5, output: path.join(d, out) }];
  const planA = g.createPlan(job("a.mp4"), cat, { now: NOW });
  const planB = g.createPlan(job("b.mp4"), cat, { now: NOW });
  const ctx = { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY };
  const a = await g.runApprovedPlan(planA, approve(planA), ctx);
  assert.equal(a.failed.billed, "unknown (sent, no answer)");
  await assert.rejects(g.runApprovedPlan(planB, approve(planB), ctx), /not checked yet/);
  assert.equal(posts, 1);
});

test("unsettled: two processes running DIFFERENT approved plans of one project at the same time send only one", async () => {
  const d = tmp();
  const cat = catalog();
  cat.models.f = { ...cat.models["paid-i2v"], provider: "fake", inputs: [], fieldMap: {}, secondsOptions: undefined };
  const planA = g.createPlan([{ id: "A", model: "f", seconds: 1, output: path.join(d, "a.mp4") }], cat, { now: NOW });
  const planB = g.createPlan([{ id: "B", model: "f", seconds: 1, output: path.join(d, "b.mp4") }], cat, { now: NOW });
  fs.writeFileSync(path.join(d, "a.json"), JSON.stringify({ plan: planA, approval: approve(planA), catalog: cat }));
  fs.writeFileSync(path.join(d, "b.json"), JSON.stringify({ plan: planB, approval: approve(planB), catalog: cat }));
  const startAt = String(Date.now() + 1500);
  // the first send gets no answer, so the job stays unsettled; the other process must see it under the send lock
  const results = await Promise.all([
    runInChild(d, startAt, path.join(d, "a.json"), "no-answer"),
    runInChild(d, startAt, path.join(d, "b.json"), "no-answer"),
  ]);
  const outs = results.map((r) => `${r.code} ${r.out} ${r.err}`).join(" | ");
  assert.deepEqual(results.map((r) => r.code), [0, 0], outs);
  assert.deepEqual(results.map((r) => stderrWithoutNodeNotices(r.err)), ["", ""], outs);
  assert.equal(fs.readFileSync(path.join(d, "sends.txt"), "utf8").trim().split("\n").length, 1, outs);
  // one ran (and failed with unknown billing); the other was stopped before its send (as a failed job, not sent, or refused)
  assert.equal(results.filter((r) => r.out.startsWith("RAN-FAILED unknown")).length, 1, outs);
  // …and stopped BECAUSE the other job is unsettled (not for any other reason). Which check stops it depends on timing,
  // both are correct and both come before any send: the check before each job ("an earlier paid job …", when the
  // other process had already written job-sending) or the one under the send lock ("another paid job …", when both
  // passed the first check at the same moment). Or the approval is refused outright.
  const stoppedForUnsettled = /^REFUSED GENERATION_NOT_APPROVED .*|^RAN-FAILED no \(not sent\) :: (another|an earlier) paid job is not settled \(nothing was sent for this job\)/;
  assert.equal(results.filter((r) => stoppedForUnsettled.test(r.out)).length, 1, outs);
  // the stopped one never reached its send (only the other process wrote to sends.txt, once)
  const ledger = g.readLedger(path.join(d, "l.jsonl"));
  assert.equal(ledger.filter((e) => e.event === "job-sending").length, 1, outs);
  assert.equal(ledger.filter((e) => e.event === "job-failed" && e.billed === "no (not sent)").length + results.filter((r) => r.out.startsWith("REFUSED")).length, 1, outs);
  assert.equal(results.filter((r) => r.out.startsWith("REFUSED") && !/not checked yet|not settled/.test(r.out)).length, 0, outs);
  assert.equal(g.unsettledJobs(g.readLedger(path.join(d, "l.jsonl"))).length, 1);
});

test("unsettled: a check recorded while the run is still going is refused; a later unknown result reopens a checked job", async () => {
  const d = tmp();
  const ledgerFile = path.join(d, "l.jsonl");
  const A = "a".repeat(64);
  // a run of this very process is still going (run-start with our pid, no run-end)
  fs.writeFileSync(ledgerFile, ledgerLine({ event: "run-start", planDigest: A, pid: process.pid }) + ledgerLine({ event: "job-sending", planDigest: A, id: "S09", provider: "fal" }));
  assert.throws(() => g.recordBillingChecked(ledgerFile, { planDigest: A.slice(0, 12), id: "S09", note: "x" }), /still going/);
  // the run ended: the check is accepted and settles the job
  fs.appendFileSync(ledgerFile, ledgerLine({ event: "run-end", planDigest: A }));
  g.recordBillingChecked(ledgerFile, { planDigest: A.slice(0, 12), id: "S09", note: "dashboard: nothing yet" });
  assert.deepEqual(g.unsettledJobs(g.readLedger(ledgerFile)), []);
  // anything that may bill after the check opens it again
  fs.appendFileSync(ledgerFile, ledgerLine({ event: "job-accepted", planDigest: A, id: "S09", requestId: "r9" }));
  assert.equal(g.unsettledJobs(g.readLedger(ledgerFile)).length, 1);
  fs.appendFileSync(ledgerFile, ledgerLine({ event: "billing-checked", planDigest: A, id: "S09" }) + ledgerLine({ event: "job-failed", planDigest: A, id: "S09", billed: "unknown" }));
  assert.equal(g.unsettledJobs(g.readLedger(ledgerFile)).length, 1);
});

test("download: an ftyp file whose brand is not MP4 (QuickTime MOV, M4A, AVIF) is not taken as MP4", () => {
  const head = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`, "latin1"), Buffer.alloc(100)]);
  assert.equal(g.sniffFormat(head("isom")), "mp4");
  assert.equal(g.sniffFormat(head("qt  ")), "ftyp:qt");
  assert.equal(g.sniffFormat(head("M4A ")), "ftyp:M4A");
  assert.equal(g.sniffFormat(head("avif")), "ftyp:avif");
});

test("run: an input replaced after the approval (even between two jobs) is never sent", async () => {
  const d = tmp();
  const cat = catalog();
  cat.models.f = { ...cat.models["paid-i2v"], provider: "fake", fieldMap: {}, secondsOptions: undefined };
  const image = pngFile(d);
  const sent = [];
  const fake = {
    run: async (job, m, ctx) => {
      ctx.sending();
      sent.push(Buffer.from(ctx.inputs.image));
      fs.writeFileSync(image, Buffer.concat([fs.readFileSync(image), Buffer.from("swapped")])); // replaced while job A runs
      fs.writeFileSync(job.output, Buffer.alloc(2000));
      return { requestId: `r-${job.id}` };
    },
  };
  const plan = g.createPlan([
    { id: "A", model: "f", prompt: "p", image, seconds: 1, output: path.join(d, "a.mp4") },
    { id: "B", model: "f", prompt: "p", image, seconds: 1, output: path.join(d, "b.mp4") },
  ], cat, { now: NOW });
  const original = fs.readFileSync(image);
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, providers: { fake } });
  assert.deepEqual(r.done, ["A"]);
  assert.equal(r.failed.id, "B");
  assert.match(r.failed.error, /changed after the approval/);
  assert.equal(r.failed.billed, "no (not sent)");
  assert.equal(sent.length, 1);
  assert.ok(sent[0].equals(original), "the bytes sent are the approved ones");
});

test("plan: an identical re-estimate is a new plan (new digest) that needs its own approval", () => {
  const d = tmp();
  const jobs = [{ id: "A", model: "mock-i2v", prompt: "p", seconds: 1, output: path.join(d, "a.mp4") }];
  const p1 = g.createPlan(jobs, catalog(), { now: NOW });
  const p2 = g.createPlan(jobs, catalog(), { now: NOW });
  assert.notEqual(p1.digest, p2.digest);
  assert.match(g.checkApproval(p2, approve(p1), [], { catalog: catalog(), now: NOW }).problems.join(), /approval names a different plan/);
});

test("download: the real format is checked (a video result that is not MP4 is refused, nothing is saved)", async () => {
  assert.equal(g.sniffFormat(fakeMp4()), "mp4");
  assert.equal(g.sniffFormat(Buffer.from("<html>error</html>")), "unknown");
  const cases = [
    [Buffer.concat([Buffer.from("<html>"), Buffer.alloc(3000, 32)]), /not an MP4 video/],
    [fakeMp4(), /not a playable video/], // "ftyp" but no video stream (like M4A / AVIF)
  ];
  for (const [body, expected] of cases) {
    const d = tmp();
    const cat = catalog();
    const fetchImpl = async (url, init = {}) => {
      if (init.method === "POST") return fakeResponse({ request_id: "r3" });
      if (url.endsWith("/status")) return fakeResponse({ status: "COMPLETED" });
      // no URLs in the submit answer: built from owner/app only (fal docs; 2026-12-17 fix, was the full model id -> 405)
      if (url === "https://queue.fal.run/fal-ai/kling-video/requests/r3") return fakeResponse({ video: { url: "https://v3.fal.media/out.mp4" } });
      if (url === "https://v3.fal.media/out.mp4") return fakeResponse(body, { type: "application/octet-stream" });
      throw new Error(`unexpected ${url}`);
    };
    const out = path.join(d, "o.mp4");
    const plan = g.createPlan([{ id: "S09", model: "paid-i2v", prompt: "mug", image: pngFile(d), seconds: 5, output: out }], cat, { now: NOW });
    const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
    assert.match(r.failed.error, expected);
    assert.equal(r.failed.billed, "unknown");
    assert.equal(fs.existsSync(out), false);
    assert.deepEqual(fs.readdirSync(d).filter((f) => f.startsWith("o.mp4")), [], "no temporary file left");
  }
});

test("run: a paid plan needs allowPaid, and --mock refuses a paid plan; nothing is sent", async () => {
  const d = tmp();
  const cat = catalog();
  let sends = 0;
  const fetchImpl = async () => { sends++; throw new Error("must not be called"); };
  const plan = g.createPlan([{ id: "A", model: "paid-i2v", prompt: "p", image: pngFile(d), seconds: 5, output: path.join(d, "a.mp4") }], cat, { now: NOW });
  const base = { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, fetchImpl, readKey: () => KEY };
  await assert.rejects(g.runApprovedPlan(plan, approve(plan), base), /needs --paid/);
  await assert.rejects(g.runApprovedPlan(plan, approve(plan), { ...base, mockOnly: true, allowPaid: true }), /--mock run, but/);
  assert.equal(sends, 0);
  assert.equal(fs.existsSync(path.join(d, "l.jsonl")), false);
  assert.equal(fs.existsSync(g.runMarkerFile(path.join(d, "l.jsonl"), plan.digest)), false);
});

test("run: the first failure stops the rest and nothing is retried", async () => {
  const d = tmp();
  let calls = 0;
  const failing = { run: async () => { calls++; throw new Error("boom"); } };
  const cat = { models: { f: { provider: "fake", model: "m", kind: "i2v", unit: "second", inputs: [], usdPerUnit: 0.01, priceStatus: "official", priceSource: "https://x", priceCheckedAt: "2026-12-15", enabled: true } } };
  const plan = g.createPlan([
    { id: "A", model: "f", seconds: 1, output: path.join(d, "a.mp4") },
    { id: "B", model: "f", seconds: 1, output: path.join(d, "b.mp4") },
  ], cat, { now: NOW });
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, providers: { fake: failing } });
  assert.equal(r.ok, false);
  assert.equal(calls, 1);
  assert.deepEqual(r.skipped, ["B"]);
  const failed = g.readLedger(path.join(d, "l.jsonl")).find((e) => e.event === "job-failed");
  assert.match(failed.note, /not retried/);
  assert.equal(failed.billed, "no (not sent)");
  assert.equal(fs.existsSync(path.join(d, "a.mp4.reserved")) || fs.existsSync(path.join(d, "b.mp4.reserved")), false);
});

test("fal: one submit with the mapped fields, status polling, download; the key never reaches the ledger", async () => {
  const d = tmp();
  const cat = catalog();
  const calls = [];
  const video = await realMp4();
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers, redirect: init.redirect, body: init.body ? JSON.parse(init.body) : null });
    // fal's own queue URLs (owner/app + this request) pass the check; the GETs go to the URLs built from owner/app
    if (init.method === "POST") return fakeResponse({ request_id: "r1", status_url: "https://queue.fal.run/fal-ai/kling-video/requests/r1/status", response_url: "https://queue.fal.run/fal-ai/kling-video/requests/r1" });
    if (url.endsWith("/status")) return fakeResponse({ status: calls.filter((c) => c.url.endsWith("/status")).length < 2 ? "IN_PROGRESS" : "COMPLETED" });
    if (url === "https://queue.fal.run/fal-ai/kling-video/requests/r1") return fakeResponse({ video: { url: "https://v3.fal.media/out.mp4" } });
    if (url === "https://v3.fal.media/out.mp4") return fakeResponse(video, { type: "video/mp4" });
    throw new Error(`unexpected ${url}`);
  };
  const out = path.join(d, "S09-take1.mp4");
  const plan = g.createPlan([{ id: "S09", model: "paid-i2v", prompt: "mug", image: pngFile(d), seconds: 5, output: out, params: { negative_prompt: "text" } }], cat, { now: NOW });
  const ledgerFile = path.join(d, "l.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
  assert.equal(r.ok, true);
  const submit = calls.filter((c) => c.method === "POST");
  assert.equal(submit.length, 1);
  assert.equal(submit[0].url, "https://queue.fal.run/fal-ai/kling-video/v3/pro/image-to-video");
  assert.equal(submit[0].headers.Authorization, `Key ${KEY}`);
  assert.equal(submit[0].redirect, "error");
  assert.equal(submit[0].body.prompt, "mug");
  assert.equal(submit[0].body.duration, "5");
  assert.equal(submit[0].body.generate_audio, false);
  assert.equal(submit[0].body.negative_prompt, "text");
  assert.match(submit[0].body.start_image_url, /^data:image\/png;base64,/);
  // the download (another host) gets no key
  assert.equal(calls.find((c) => c.url.startsWith("https://v3.fal.media")).headers, undefined);
  assert.ok(fs.readFileSync(out).equals(video));
  const ledger = fs.readFileSync(ledgerFile, "utf8");
  assert.doesNotMatch(ledger, new RegExp(KEY));
  assert.deepEqual(g.readLedger(ledgerFile).map((e) => e.event), ["run-start", "job-submit", "job-sending", "job-accepted", "job-done", "run-end"]);
});

test("fal: a status URL on another host is refused before the key is sent there; the job stays 'billed: unknown'", async () => {
  const d = tmp();
  const cat = catalog();
  const hosts = [];
  const fetchImpl = async (url, init = {}) => {
    hosts.push(new URL(url).hostname);
    if (init.method === "POST") return fakeResponse({ request_id: "r2", status_url: "https://evil.example/steal", response_url: "https://queue.fal.run/s/r2" });
    throw new Error(`unexpected ${url}`);
  };
  const plan = g.createPlan([{ id: "S09", model: "paid-i2v", prompt: "mug", image: pngFile(d), seconds: 5, output: path.join(d, "o.mp4") }], cat, { now: NOW });
  const ledgerFile = path.join(d, "l.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
  assert.equal(r.ok, false);
  assert.deepEqual(hosts, ["queue.fal.run"]);
  assert.match(r.failed.error, /unexpected host/);
  assert.equal(r.failed.requestId, "r2");
  assert.equal(r.failed.billed, "unknown");
  assert.ok(g.readLedger(ledgerFile).some((e) => e.event === "job-accepted" && e.requestId === "r2"));
});

test("fal: a network error on submit is not retried and the error text carries no key", async () => {
  const d = tmp();
  const cat = catalog();
  let posts = 0;
  const fetchImpl = async (url, init = {}) => {
    if (init.method === "POST") {
      posts++;
      throw new Error(`socket hang up (${KEY})`);
    }
    throw new Error("unexpected");
  };
  const plan = g.createPlan([{ id: "S09", model: "paid-i2v", prompt: "mug", image: pngFile(d), seconds: 5, output: path.join(d, "o.mp4") }], cat, { now: NOW });
  const ledgerFile = path.join(d, "l.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY });
  assert.equal(posts, 1);
  assert.match(r.failed.error, /no response .*not retried/);
  // the POST went out but no answer came back: the provider may have the job -> "billed: unknown", never "no"
  assert.equal(r.failed.billed, "unknown (sent, no answer)");
  assert.ok(g.readLedger(ledgerFile).some((e) => e.event === "job-sending"));
  assert.doesNotMatch(fs.readFileSync(ledgerFile, "utf8"), new RegExp(KEY));
});

test("replicate: files uploaded, ONE prediction POST (no SDK retry), failure reported and not re-submitted", async () => {
  const d = tmp();
  const cat = catalog();
  const audio = path.join(d, "S03.wav");
  fs.writeFileSync(audio, Buffer.alloc(2000));
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers, redirect: init.redirect, body: init.body });
    if (url === "https://api.replicate.com/v1/files") return fakeResponse({ urls: { get: `https://api.replicate.com/v1/files/f${calls.length}` } });
    if (url.endsWith("/predictions") && init.method === "POST") return fakeResponse({ id: "p1", status: "starting" });
    if (url === "https://api.replicate.com/v1/predictions/p1") return fakeResponse({ id: "p1", status: "failed", error: "nsfw filter" });
    throw new Error(`unexpected ${url}`);
  };
  const plan = g.createPlan([{ id: "S03", model: "paid-s2v", prompt: "talk", image: pngFile(d), audio, seconds: 2.3, output: path.join(d, "S03-take1.mp4") }], cat, { now: NOW });
  assert.equal(plan.estimate.totalUsd, 0.115);
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
  assert.equal(r.ok, false);
  assert.match(r.failed.error, /prediction p1 failed/);
  assert.equal(r.failed.billed, "unknown");
  const predictions = calls.filter((c) => c.url.endsWith("/predictions") && c.method === "POST");
  assert.equal(predictions.length, 1);
  assert.equal(predictions[0].url, "https://api.replicate.com/v1/models/wan-video/wan-2.2-s2v/predictions");
  assert.equal(predictions[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal(predictions[0].redirect, "error");
  const input = JSON.parse(predictions[0].body).input;
  assert.equal(input.prompt, "talk");
  assert.match(input.image, /^https:\/\/api\.replicate\.com\/v1\/files\//);
  assert.match(input.audio, /^https:\/\/api\.replicate\.com\/v1\/files\//);
  assert.equal(calls.filter((c) => c.url.endsWith("/files")).length, 2);
});

test("keys: read from the environment or an env file, never required for estimates; error texts are redacted", () => {
  const d = tmp();
  const envFile = path.join(d, ".env");
  fs.writeFileSync(envFile, 'FAL_KEY="abc"\n');
  assert.equal(g.readApiKey("FAL_KEY", { env: {}, envFile }), "abc");
  assert.equal(g.readApiKey("FAL_KEY", { env: { FAL_KEY: "env" }, envFile }), "env");
  assert.equal(g.readApiKey("NOPE", { env: {}, envFile }), null);
  const msg = g.safeMessage(new Error(`failed for ${KEY} at https://x.example/a?token=zzz Authorization: Bearer abcdefghijklmnop`), [KEY]);
  assert.doesNotMatch(msg, new RegExp(`${KEY}|token=zzz|abcdefghijklmnop`));
});
