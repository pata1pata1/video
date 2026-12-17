// 外部 AI サービスのエラー詳細を安全に記録する共通機能（core/generation/providerErrors.mjs、2026-12-17 ユーザー承認）を、
// 通信なし・無課金で確かめる。fal・Replicate は偽の fetch（実物の Response を含む）で呼び、実際の API には一切つながない。
// キーは偽の値だけ。台帳に残るのは許可した項目（段階・HTTP 状態・エラーの種類・項目名・リクエスト ID・課金単位）だけ。
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadGeneration, REMOTION_ROOT } from "../scripts/lib/engine.mjs";

// isolation: the keys the generation code reads are removed from this test process (not saved, not restored)
for (const n of ["FAL_KEY", "REPLICATE_API_TOKEN"]) delete process.env[n];
const g = await loadGeneration();
const audit = await import(pathToFileURL(path.join(REMOTION_ROOT, "src", "core", "projects", "audit.mts")).href);

const made = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ad-perr-"));
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NOW = new Date("2026-12-17T12:00:00Z");
const KEY = "0a1b2c3d-1111-2222-3333-444455556666:00112233445566778899aabbccddeeff"; // fal-shaped fake key
const RID = "01a28347-dc68-7db0-8e55-1c925ea470b6";
const SIGNED = "https://v3.fal.media/files/x/out.mp4?X-Amz-Signature=deadbeef&X-Amz-Credential=AKIAFAKE";
const PERSONAL = "ゆたてぃ 東京都千代田区1-1 090-0000-0000";
const DATA_URI = `data:image/png;base64,${"A".repeat(4000)}`;

const catalog = () => ({
  models: {
    "paid-i2v": {
      provider: "fal", model: "fal-ai/kling-video/v3/pro/image-to-video", kind: "i2v", unit: "second", usdPerUnit: 0.112,
      priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: "2026-12-15", enabled: true,
      inputs: ["prompt", "image"], fieldMap: { prompt: "prompt", image: "start_image_url", seconds: "duration" }, secondsAsString: true,
      secondsOptions: [5, 10], fixed: { generate_audio: false },
    },
    "paid-s2v": {
      provider: "replicate", model: "wan-video/wan-2.2-s2v", kind: "s2v", unit: "second", usdPerUnit: 0.05,
      priceStatus: "official", priceSource: "https://replicate.com/x", priceCheckedAt: "2026-12-15", enabled: true,
      inputs: ["prompt", "image", "audio"], fieldMap: { prompt: "prompt", image: "image", audio: "audio" },
    },
    "mock-i2v": { provider: "mock", model: "local-ffmpeg", kind: "i2v", unit: "second", inputs: ["prompt"], fieldMap: {} },
  },
});
function pngFile(dir, name = "ref.png") {
  const f = path.join(dir, name);
  fs.writeFileSync(f, Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"));
  return f;
}
function wavFile(dir) {
  const f = path.join(dir, "a.wav");
  fs.writeFileSync(f, Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(40)]));
  return f;
}
const approve = (plan) => ({ planDigest: plan.digest, capUsd: 1, approvedBy: "user", approvedAt: NOW.toISOString() });
const json = (body, { status = 200, headers = {} } = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const QUEUE = "https://queue.fal.run/fal-ai/kling-video/requests";
const forbidden = [KEY, "X-Amz", "AKIAFAKE", "data:image", "base64", "ゆたてぃ", "090-0000", "千代田", "secret prompt", "please"];

async function realMp4() {
  const d = tmp();
  const out = path.join(d, "m.mp4");
  const plan = g.createPlan([{ id: "M", model: "mock-i2v", prompt: "p", seconds: 1, output: out }], catalog(), { now: NOW });
  await g.runApprovedPlan(plan, approve(plan), { catalog: catalog(), ledgerFile: path.join(d, "l.jsonl"), now: NOW });
  return fs.readFileSync(out);
}

/** One fal job with a fake fetch; returns the result, the ledger text and every call made. */
async function falRun(answer) {
  const d = tmp();
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers ?? null, redirect: init.redirect });
    return answer(url, init, calls);
  };
  const plan = g.createPlan([{ id: "S09", model: "paid-i2v", prompt: "secret prompt", image: pngFile(d), seconds: 5, output: path.join(d, "o.mp4") }], catalog(), { now: NOW });
  const ledgerFile = path.join(d, "l.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: catalog(), ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
  return { r, d, ledgerFile, ledger: fs.readFileSync(ledgerFile, "utf8"), calls, plan };
}
const noLeaks = (text, extra = []) => {
  for (const s of [...forbidden, ...extra]) assert.ok(!text.includes(s), `leaked: ${s}`);
};

test("fal 422 on the result: stage, HTTP status, error type, field, request id and the status facts are kept; nothing else", async () => {
  const { r, ledger, calls } = await falRun((url, init) => {
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: "COMPLETED", metrics: { inference_time: 28.091 } });
    return json({
      detail: [
        { loc: ["body", "start_image_url"], msg: `please fix ${PERSONAL} ${KEY}`, type: "unsupported_image_format", url: SIGNED, input: DATA_URI, ctx: { supported_formats: ["png"], prompt: "secret prompt" } },
        { loc: ["body", `x${KEY}`], msg: "please", type: `evil ${KEY}`, input: "secret prompt" },
      ],
    }, { status: 422, headers: { "x-fal-request-id": RID, "x-fal-billable-units": "0", "set-cookie": `s=${KEY}` } });
  });
  assert.equal(r.ok, false);
  assert.equal(r.failed.billed, "unknown", "a diagnosis never settles the bill");
  const d = r.failed.diagnostic;
  assert.equal(d.provider, "fal");
  assert.equal(d.stage, "result");
  assert.equal(d.httpStatus, 422);
  assert.deepEqual(d.errorTypes, ["unsupported_image_format", "unknown"]);
  assert.deepEqual(d.fields, ["start_image_url"]);
  assert.equal(d.requestId, RID);
  assert.equal(d.billableUnits, "0");
  assert.equal(d.providerStatus, "COMPLETED");
  assert.equal(d.inferenceSeconds, 28.09);
  assert.equal(d.body, "json");
  assert.equal(d.retried, false);
  assert.ok(g.isSafeDiagnostic(d));
  assert.match(r.failed.error, /HTTP 422; status COMPLETED; error type unsupported_image_format, unknown; field start_image_url/);
  // the official URL form (owner/app only), one submit, GET only afterwards, no redirects with the key
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
  assert.ok(calls.some((c) => c.url === `${QUEUE}/${RID}/status`));
  assert.ok(calls.some((c) => c.url === `${QUEUE}/${RID}`));
  assert.ok(calls.every((c) => c.redirect === "error"));
  noLeaks(ledger);
  assert.doesNotMatch(ledger, /https?:\/\//, "no URL in the ledger");
});

test("an error body larger than 16 KiB is not read past the limit and not parsed; nothing of it is kept", async () => {
  const big = JSON.stringify({ detail: [{ type: "file_too_large", msg: KEY, input: "x".repeat(40_000) }] });
  let pulled = 0;
  const stream = new ReadableStream({
    pull(c) {
      pulled++;
      if (pulled > 50) return c.close();
      c.enqueue(new TextEncoder().encode(big.slice((pulled - 1) * 1024, pulled * 1024)));
    },
  });
  const { r, ledger } = await falRun((url, init) => (init.method === "POST" ? new Response(stream, { status: 400 }) : json({})));
  const d = r.failed.diagnostic;
  assert.equal(d.stage, "submit");
  assert.equal(d.httpStatus, 400);
  assert.equal(d.body, "too-large");
  assert.deepEqual(d.errorTypes, ["unknown"]);
  assert.equal(d.cause, "unknown");
  // 17 chunks are read (the 17th passes 16 KiB and stops it); the stream may have pulled one more ahead of the reader
  assert.ok(pulled <= 18, `the read stopped at the first chunk past 16 KiB (${pulled} chunks of 1 KiB pulled)`);
  assert.equal(r.failed.billed, "unknown (sent, no answer)");
  noLeaks(ledger);
});

test("a non-JSON body (an HTML page echoing the key), an empty body and an unknown error shape give 'cause unknown'", async () => {
  for (const [res, body] of [
    [new Response(`<html>${KEY} ${PERSONAL}</html>`, { status: 502 }), "not-json"],
    [new Response("", { status: 500 }), "empty"],
    [json({ error: { message: `${KEY} secret prompt` } }, { status: 422 }), "json"],
    [json([`${KEY}`], { status: 422 }), "json"],
  ]) {
    const { r, ledger } = await falRun((url, init) => (init.method === "POST" ? res : json({})));
    const d = r.failed.diagnostic;
    assert.equal(d.body, body);
    assert.deepEqual(d.errorTypes, ["unknown"]);
    assert.equal(d.cause, "unknown", "nothing is guessed");
    noLeaks(ledger);
  }
});

test("fal request errors: the error_type field and the X-Fal-Error-Type header are read from the allowlist only", async () => {
  const { r, ledger } = await falRun((url, init) => (init.method === "POST"
    ? json({ detail: `Request timed out ${KEY}`, error_type: "request_timeout" }, { status: 504, headers: { "x-fal-error-type": "request_timeout", "x-fal-request-id": "not a valid id!" } })
    : json({})));
  const d = r.failed.diagnostic;
  assert.deepEqual(d.errorTypes, ["request_timeout"]);
  assert.equal(d.requestId, undefined, "an invalid request id header is dropped");
  noLeaks(ledger);
  const h = await falRun((url, init) => (init.method === "POST" ? json({ detail: [] }, { status: 422, headers: { "x-fal-error-type": `<script>${KEY}` } }) : json({})));
  assert.deepEqual(h.r.failed.diagnostic.errorTypes, ["unknown"]);
  noLeaks(h.ledger);
});

test("no answer on submit: recorded as 'no response' with the stage; billed stays 'unknown (sent, no answer)'; nothing is retried", async () => {
  const { r, ledger, calls } = await falRun(() => {
    throw new Error(`socket hang up ${KEY} ${SIGNED}`);
  });
  assert.equal(calls.length, 1);
  const d = r.failed.diagnostic;
  assert.equal(d.stage, "submit");
  assert.equal(d.httpStatus, null);
  assert.equal(d.cause, "no response");
  assert.equal(r.failed.billed, "unknown (sent, no answer)");
  noLeaks(ledger);
});

test("fal status FAILED-like states and a status that reports an error: the state and error type are kept, the prose is not", async () => {
  const { r, ledger } = await falRun((url, init) => {
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: `WEIRD ${KEY}`, error: `bad ${PERSONAL}`, error_type: "content_policy_violation" });
    return json({});
  });
  const d = r.failed.diagnostic;
  assert.equal(d.stage, "status");
  assert.equal(d.providerStatus, "unknown");
  assert.equal(d.statusErrorType, "content_policy_violation");
  assert.equal(d.statusReportsError, true);
  noLeaks(ledger);
});

test("fal queue URLs: built from owner/app only; given ones must be this request under owner/app on queue.fal.run, else the key is not sent", async () => {
  assert.deepEqual(g.falQueueUrls("fal-ai/kling-video/lipsync/audio-to-video", RID), {
    status: `${QUEUE}/${RID}/status`, result: `${QUEUE}/${RID}`, source: "built",
  });
  assert.throws(() => g.falQueueUrls("fal-ai/x", "../../evil"), /not valid/);
  for (const bad of [
    { status_url: `https://queue.fal.run/other-owner/app/requests/${RID}/status`, response_url: `${QUEUE}/${RID}` },
    { status_url: `${QUEUE}/another-id/status`, response_url: `${QUEUE}/${RID}` },
    { status_url: `${QUEUE}/${RID}/status`, response_url: `http://queue.fal.run/fal-ai/kling-video/requests/${RID}` },
    { status_url: `${QUEUE}/${RID}/status`, response_url: `https://queue.fal.run.evil.example/fal-ai/kling-video/requests/${RID}` },
    { status_url: `https://user:pw@queue.fal.run/fal-ai/kling-video/requests/${RID}/status`, response_url: `${QUEUE}/${RID}` },
  ]) {
    assert.throws(() => g.falQueueUrls("fal-ai/kling-video/lipsync/audio-to-video", RID, bad), /unexpected (host|path)/);
    const { r, calls } = await falRun((url, init) => (init.method === "POST" ? json({ request_id: RID, ...bad }) : json({ status: "COMPLETED" })));
    assert.equal(calls.length, 1, "after the submit, nothing (and no key) is sent to an unchecked URL");
    assert.equal(r.failed.billed, "unknown");
  }
});

test("a good fal run records the provider's billing units with job-done (only a number)", async () => {
  const video = await realMp4();
  const { r, ledgerFile } = await falRun((url, init) => {
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: "COMPLETED" });
    if (url === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/out.mp4" } }, { headers: { "x-fal-billable-units": "5" } });
    return new Response(video, { headers: { "content-type": "video/mp4" } });
  });
  assert.equal(r.ok, true);
  assert.equal(g.readLedger(ledgerFile).find((e) => e.event === "job-done").billableUnits, "5");
  const bad = await falRun((url, init) => {
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: "COMPLETED" });
    if (url === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/out.mp4" } }, { headers: { "x-fal-billable-units": `5; ${KEY}` } });
    return new Response(video, { headers: { "content-type": "video/mp4" } });
  });
  assert.equal(g.readLedger(bad.ledgerFile).find((e) => e.event === "job-done").billableUnits, undefined);
  noLeaks(bad.ledger);
});

test("Replicate: an upload error (before sending) is 'no (not sent)'; a failed prediction keeps its state, never its prose", async () => {
  const run = async (answer) => {
    const d = tmp();
    const fetchImpl = async (url, init = {}) => answer(url, init);
    const plan = g.createPlan([{ id: "S03", model: "paid-s2v", prompt: "secret prompt", image: pngFile(d), audio: wavFile(d), seconds: 5, output: path.join(d, "o.mp4") }], catalog(), { now: NOW });
    const ledgerFile = path.join(d, "l.jsonl");
    const r = await g.runApprovedPlan(plan, approve(plan), { catalog: catalog(), ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => "r8_" + "a".repeat(30), pollMs: 1 });
    return { r, ledger: fs.readFileSync(ledgerFile, "utf8") };
  };
  const up = await run(() => json({ title: "Unauthorized", detail: `token r8_${"a".repeat(30)} invalid`, status: 401 }, { status: 401 }));
  assert.equal(up.r.failed.diagnostic.stage, "upload");
  assert.equal(up.r.failed.diagnostic.httpStatus, 401);
  assert.equal(up.r.failed.billed, "no (not sent)");
  noLeaks(up.ledger, ["r8_"]);
  const pred = await run((url, init) => {
    if (url.endsWith("/files")) return json({ urls: { get: "https://api.replicate.com/v1/files/abc" } });
    if (init.method === "POST") return json({ id: "abcdefgh1234", status: "starting" });
    return json({ id: "abcdefgh1234", status: "failed", error: `CUDA out of memory; ${PERSONAL}; ${KEY}`, metrics: { predict_time: 3.5 } });
  });
  const d = pred.r.failed.diagnostic;
  assert.equal(d.stage, "result");
  assert.equal(d.providerStatus, "failed");
  assert.equal(d.requestId, "abcdefgh1234");
  assert.equal(d.inferenceSeconds, 3.5);
  assert.deepEqual(d.errorTypes, ["unknown"]);
  assert.equal(pred.r.failed.billed, "unknown");
  noLeaks(pred.ledger, ["CUDA", "r8_"]);
});

test("diagnose (read-only): GET only, only to queue.fal.run with this id, no redirects; recorded as job-diagnosed; the job stays unsettled", async () => {
  // a failed job in a ledger
  const { ledgerFile } = await falRun((url, init) => (init.method === "POST" ? json({ request_id: RID }) : url.endsWith("/status") ? json({ status: "COMPLETED" }) : json({ detail: [] }, { status: 422 })));
  assert.equal(g.unsettledJobs(g.readLedger(ledgerFile)).length, 1);
  const job = g.jobOfRequest(ledgerFile, RID);
  assert.equal(job.provider, "fal");
  assert.deepEqual(g.diagnosisQueries("fal", job.model, RID).map((q) => q.url), [`${QUEUE}/${RID}/status?logs=1`, `${QUEUE}/${RID}`]);
  assert.deepEqual(g.diagnosisQueries("replicate", "wan-video/wan-2.2-s2v", "abcdefgh1234").map((q) => q.url), ["https://api.replicate.com/v1/predictions/abcdefgh1234"]);
  for (const bad of ["../x", "a b", "x".repeat(65), "", `${RID}?q=1`]) assert.throws(() => g.diagnosisQueries("fal", job.model, bad), /not valid/);
  assert.throws(() => g.diagnosisQueries("mock", "m", RID), /no read-only diagnosis/);
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", redirect: init.redirect, body: init.body, auth: init.headers?.Authorization });
    if (url.includes("/status")) return json({ status: "COMPLETED", logs: [{ message: PERSONAL }], metrics: { inference_time: 28.09 }, response_url: SIGNED });
    return json({ detail: "Request not found" }, { status: 404 });
  };
  const diags = await g.diagnoseRequest({ provider: "fal", model: job.model, requestId: RID, fetchImpl, readKey: () => KEY });
  assert.deepEqual(calls.map((c) => [c.method, new URL(c.url).hostname, c.redirect, c.body]), [["GET", "queue.fal.run", "error", undefined], ["GET", "queue.fal.run", "error", undefined]]);
  assert.ok(calls.every((c) => c.auth === `Key ${KEY}`));
  assert.equal(diags[0].stage, "status");
  assert.equal(diags[0].providerStatus, "COMPLETED");
  assert.equal(diags[0].inferenceSeconds, 28.09);
  assert.equal(diags[1].stage, "result");
  assert.equal(diags[1].httpStatus, 404);
  assert.equal(diags[1].cause, "unknown");
  g.recordDiagnosis(ledgerFile, { requestId: RID, diagnostics: diags });
  const entries = g.readLedger(ledgerFile);
  assert.equal(entries.at(-1).event, "job-diagnosed");
  assert.equal(g.unsettledJobs(entries).length, 1, "a diagnosis does not settle the job");
  noLeaks(fs.readFileSync(ledgerFile, "utf8"));
  assert.throws(() => g.recordDiagnosis(ledgerFile, { requestId: "ffffffff-0000-0000-0000-000000000000", diagnostics: [] }), /no job with request/);
  // no answer while diagnosing (first or second GET): the whole diagnosis stops, the message has no key, nothing is recorded
  const ledgerBefore = fs.readFileSync(ledgerFile, "utf8");
  for (const failAt of [1, 2]) {
    let n = 0;
    const flaky = async (url) => {
      n++;
      if (n === failAt) throw new Error(`boom ${KEY} ${SIGNED}`);
      return json({ status: "COMPLETED" });
    };
    await assert.rejects(g.diagnoseRequest({ provider: "fal", model: job.model, requestId: RID, fetchImpl: flaky, readKey: () => KEY }), (e) => {
      assert.match(e.message, /no answer from the provider.*nothing recorded/);
      noLeaks(e.message);
      return true;
    });
  }
  // an answer whose body breaks off while being read, or a 2xx answer that is not JSON: stop, nothing recorded
  const cut = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"status":"COMP')); c.error(new Error(`reset ${KEY}`)); } }));
  for (const answer of [cut, () => new Response("<html>ok</html>", { status: 200 }), () => new Response(new ReadableStream({ start(c) { c.error(new Error("reset")); } }), { status: 422 }),
    () => new Response("y".repeat(20_000), { status: 422, headers: { "content-length": "20000" } })]) {
    for (const failAt of [1, 2]) {
      let n = 0;
      await assert.rejects(g.diagnoseRequest({ provider: "fal", model: job.model, requestId: RID, readKey: () => KEY, fetchImpl: async () => (++n === failAt ? answer() : json({ status: "COMPLETED" })) }), (e) => {
        assert.match(e.message, /nothing recorded/);
        noLeaks(e.message);
        return true;
      });
    }
  }
  assert.equal(fs.readFileSync(ledgerFile, "utf8"), ledgerBefore);
  // the real HTTP status of an answer is kept (202 is not turned into 200), with its billing units
  const d202 = await g.diagnoseRequest({ provider: "fal", model: job.model, requestId: RID, readKey: () => KEY, fetchImpl: async () => json({ status: "IN_QUEUE" }, { status: 202, headers: { "x-fal-billable-units": "5" } }) });
  assert.equal(d202[0].httpStatus, 202);
  assert.equal(d202[0].billableUnits, "5");
  // the cleanup audit accepts the new line and still sees the unsettled job
  const parsed = audit.parseGenerationLedger(fs.readFileSync(ledgerFile, "utf8"));
  assert.deepEqual(parsed.problems, []);
  assert.equal(audit.ledgerOpenItems(parsed.entries).unsettled.length, 1);
  assert.deepEqual(audit.findSecrets(fs.readFileSync(ledgerFile, "utf8"), [KEY]), []);
});

test("CLI generate diagnose: shows the planned GETs and sends nothing without --confirm-read-only-query; unknown / bad ids are refused; no key, nothing recorded", async () => {
  const { aiDrama } = await import("../scripts/lib/engine.mjs");
  const TYPE = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  // isolation: the real remotion/.env is never read, and no network call may happen
  const realRead = fs.readFileSync;
  const envFile = path.join(REMOTION_ROOT, ".env").toLowerCase();
  // the real remotion/.env reads as empty (its keys never reach the test)
  fs.readFileSync = function (p, ...rest) {
    if (typeof p === "string" && path.resolve(p).toLowerCase() === envFile) return rest.length ? "" : Buffer.alloc(0);
    return realRead.call(fs, p, ...rest);
  };
  const realFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    throw new Error("no network in tests");
  };
  const out = [];
  const [log, err] = [console.log, console.error];
  const cli = async (...args) => {
    out.length = 0;
    console.log = (...a) => out.push(a.join(" "));
    console.error = (...a) => out.push(a.join(" "));
    try {
      return { code: await aiDrama.runAiDramaCli([...args, `--projects-root=${root}`]), out: out.join("\n") };
    } catch (e) {
      return { code: 1, out: `${out.join("\n")}\n${e.message}` };
    } finally {
      Object.assign(console, { log, error: err });
    }
  };
  const root = tmp();
  try {
    fs.mkdirSync(path.join(root, "ai-drama"));
    for (const dir of ["app", "_shared"]) fs.cpSync(path.join(TYPE, dir), path.join(root, "ai-drama", dir), { recursive: true });
    const drama = path.join(root, "d.json");
    fs.writeFileSync(drama, JSON.stringify({ version: 1, title: "t", video: { width: 1920, height: 1080, fps: 30 }, shots: [{ id: "S01", visual: "title", duration: 1 }] }));
    const made = await cli("new", "--project=p", `--from=${drama}`);
    assert.equal(made.code, 0, made.out);
    const ledgerFile = path.join(root, "ai-drama", "p", "assets", "generation-ledger.jsonl");
    const D = "a".repeat(64);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, [
      { event: "run-start", planDigest: D, pid: 1 },
      { event: "job-sending", planDigest: D, id: "S01", provider: "fal", model: "fal-ai/kling-video/lipsync/audio-to-video" },
      { event: "job-accepted", planDigest: D, id: "S01", provider: "fal", model: "fal-ai/kling-video/lipsync/audio-to-video", requestId: RID },
      { event: "job-failed", planDigest: D, id: "S01", provider: "fal", model: "fal-ai/kling-video/lipsync/audio-to-video", requestId: RID, billed: "unknown", error: "x" },
      { event: "run-end", planDigest: D },
    ].map((e) => JSON.stringify({ at: NOW.toISOString(), ...e })).join("\n") + "\n");
    const before = fs.readFileSync(ledgerFile, "utf8");
    let r = await cli("generate", "diagnose", "--project=p", `--request=${RID}`);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, new RegExp(`GET ${QUEUE}/${RID}/status\\?logs=1`));
    assert.match(r.out, new RegExp(`GET ${QUEUE}/${RID}\\n`));
    assert.match(r.out, /Nothing was sent/);
    r = await cli("generate", "diagnose", "--project=p", "--request=ffffffff-0000-0000-0000-000000000000", "--confirm-read-only-query");
    assert.equal(r.code, 1);
    assert.match(r.out, /not in this project's ledger/);
    assert.ok(!r.out.includes("ffffffff-0000"), "an unknown id is not echoed (it may be a mistyped token)");
    r = await cli("generate", "diagnose", "--project=p", "--request=../../x", "--confirm-read-only-query");
    assert.equal(r.code, 1);
    assert.match(r.out, /--request=/);
    // with the flag but no key available: refused before any GET, nothing recorded
    r = await cli("generate", "diagnose", "--project=p", `--request=${RID}`, "--confirm-read-only-query");
    assert.equal(r.code, 1);
    assert.match(r.out, /FAL_KEY is not set/);
    assert.equal(fetchCalls, 0, "no network call");
    assert.equal(fs.readFileSync(ledgerFile, "utf8"), before, "nothing recorded");
    // status still shows the job as not settled
    r = await cli("generate", "status", "--project=p");
    assert.match(r.out, /NOT SETTLED/);
  } finally {
    fs.readFileSync = realRead;
    globalThis.fetch = realFetch;
  }
});

test("Codex review fixes: download errors keep only a fixed text; a bad request id is never recorded; fal URLs are rebuilt from owner/app", async () => {
  // a download host that answers with a personal value in its content-type: only the fixed text and the diagnostic are kept
  const dl = await falRun((url, init) => {
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: "COMPLETED" });
    if (url === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/out.mp4" } }, { headers: { "x-fal-billable-units": "5" } });
    // (a header can only hold ASCII: a personal value of that kind stands in for it)
    return new Response("x".repeat(3000), { headers: { "content-type": `text/plain; name=alice@example.com ${KEY}` } });
  });
  assert.match(dl.r.failed.error, /download of the result: the download is not a video \/ image \(content-type\)/);
  assert.equal(dl.r.failed.diagnostic.stage, "download");
  assert.equal(dl.r.failed.diagnostic.billableUnits, "5", "billing units read before a later failure are kept");
  noLeaks(dl.ledger, ["alice@example.com", "text/plain"]);
  noLeaks(dl.r.failed.error, ["alice@example.com", "text/plain"]);
  // a download host error: its HTTP status (from the fixed form only)
  const dl404 = await falRun((url, init) => {
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: "COMPLETED" });
    if (url === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/out.mp4" } });
    return new Response(`gone ${KEY}`, { status: 404 });
  });
  assert.equal(dl404.r.failed.diagnostic.httpStatus, 404);
  noLeaks(dl404.ledger);
  // a request id that is too long / not a string: never recorded or printed; billed stays unknown (it was sent)
  // (a key echoed as the id: the secret part of the key is id-shaped, letters and digits only)
  const keyLike = KEY.split(":")[1];
  for (const bad of ["A".repeat(5000), "a/b", "", 12345678, { id: KEY }, keyLike]) {
    const r = await falRun((url, init) => (init.method === "POST" ? json({ request_id: bad }) : json({})));
    assert.equal(r.r.failed.billed, "unknown (sent, no answer)", `request_id ${JSON.stringify(bad).slice(0, 20)}: ${r.r.failed.error}`);
    assert.equal(r.r.failed.requestId, null);
    assert.ok(!r.ledger.includes("AAAAAAAAAAAAAAAA") && !r.ledger.includes('"a/b"') && !r.ledger.includes(keyLike));
    assert.ok(!r.r.failed.error.includes(keyLike));
    assert.ok(!g.readLedger(r.ledgerFile).some((e) => e.event === "job-accepted"));
    noLeaks(r.ledger);
  }
  // a piece of the key in an error header (x-fal-request-id): the whole diagnostic is dropped, not recorded
  const hdr = await falRun((url, init) => (init.method === "POST" ? json({ detail: [{ type: "file_too_large" }] }, { status: 422, headers: { "x-fal-request-id": keyLike } }) : json({})));
  assert.equal(hdr.r.failed.diagnostic, undefined);
  assert.ok(!hdr.ledger.includes(keyLike));
  assert.equal(g.holdsSecretValue({ requestId: keyLike }, [KEY]), true);
  assert.equal(g.holdsSecretValue({ requestId: RID, httpStatus: 422 }, [KEY]), false);
  // the same check in a diagnosis: a diagnostic holding a piece of the key is left out
  const dk = await g.diagnoseRequest({ provider: "fal", model: "fal-ai/kling-video/v3/pro/image-to-video", requestId: keyLike, readKey: () => KEY, fetchImpl: async () => json({ status: "COMPLETED" }) });
  assert.deepEqual(dk, [], "every diagnostic holding a piece of the key is left out");
  // fal's own URLs with the full model id are accepted as a check, but the GETs go to owner/app (no 405); a query is refused
  const full = "https://queue.fal.run/fal-ai/kling-video/v3/pro/image-to-video/requests";
  const ok = await falRun((url, init) => (init.method === "POST" ? json({ request_id: RID, status_url: `${full}/${RID}/status`, response_url: `${full}/${RID}` }) : url.endsWith("/status") ? json({ status: "COMPLETED" }) : json({ detail: [] }, { status: 422 })));
  assert.deepEqual(ok.calls.slice(1).map((c) => c.url), [`${QUEUE}/${RID}/status`, `${QUEUE}/${RID}`]);
  assert.equal(ok.r.failed.diagnostic.urlSource, "submit-response");
  for (const given of [{ status_url: `${QUEUE}/${RID}/status?x=1` }, { response_url: `${QUEUE}/${RID}#a` }, { status_url: `${QUEUE}/%2e%2e/${RID}/status` }, { response_url: 42 }]) {
    assert.throws(() => g.falQueueUrls("fal-ai/kling-video/lipsync/audio-to-video", RID, given), /unexpected path|not a URL/);
  }
  for (const model of ["fal-ai/../x", "./kling-video", "fal-ai/kling-video/..", "fal-ai"]) assert.throws(() => g.falQueueUrls(model, RID), /not valid/);
});

test("Codex review fixes: the job of a request id is found the same way for diagnosing and recording; duplicates are refused", async () => {
  const d = tmp();
  const ledgerFile = path.join(d, "l.jsonl");
  const D1 = "b".repeat(64);
  const line = (e) => JSON.stringify({ at: NOW.toISOString(), planDigest: D1, ...e });
  fs.writeFileSync(ledgerFile, [
    line({ event: "job-accepted", id: "S01", provider: "fal", model: "fal-ai/kling-video/x", requestId: RID }),
    line({ event: "job-failed", id: "S01", provider: "fal", model: "fal-ai/kling-video/x", requestId: RID, billed: "unknown" }),
    line({ event: "billing-checked", id: "S01", requestId: RID, checkedBy: "user", note: "dashboard: not billed" }),
  ].join("\n") + "\n");
  assert.deepEqual(g.jobOfRequest(ledgerFile, RID), { planDigest: D1, id: "S01", provider: "fal", model: "fal-ai/kling-video/x" });
  const rec = g.recordDiagnosis(ledgerFile, { requestId: RID, diagnostics: [{ provider: "fal", stage: "result", httpStatus: 404, errorTypes: ["unknown"], fields: [], cause: "unknown" }] });
  assert.equal(rec.provider, "fal");
  const last = g.readLedger(ledgerFile).at(-1);
  assert.equal(last.event, "job-diagnosed");
  assert.equal(last.model, "fal-ai/kling-video/x");
  fs.appendFileSync(ledgerFile, line({ event: "job-accepted", id: "S02", provider: "fal", model: "fal-ai/kling-video/x", requestId: RID }) + "\n");
  assert.throws(() => g.jobOfRequest(ledgerFile, RID), /more than one job/);
  assert.throws(() => g.recordDiagnosis(ledgerFile, { requestId: RID, diagnostics: [] }), /more than one job/);
});

test("Codex review fixes: the 16 KiB limit holds for a declared length, a single huge chunk and a body without a stream", async () => {
  const big = new Response("y".repeat(20_000), { status: 422, headers: { "content-length": "20000" } });
  const r1 = await falRun((url, init) => (init.method === "POST" ? big : json({})));
  assert.equal(r1.r.failed.diagnostic.body, "too-large");
  const oneChunk = new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify({ detail: [{ type: "file_too_large", msg: "z".repeat(1_000_000) }] }))); c.close(); } }), { status: 422 });
  const r2 = await falRun((url, init) => (init.method === "POST" ? oneChunk : json({})));
  assert.equal(r2.r.failed.diagnostic.body, "too-large");
  assert.deepEqual(r2.r.failed.diagnostic.errorTypes, ["unknown"]);
  // exactly at the limit is read; one byte more is not
  const at = (n) => JSON.stringify({ detail: [{ type: "file_too_large", pad: "p".repeat(n) }] });
  const base = at(0).length;
  const r3 = await falRun((url, init) => (init.method === "POST" ? new Response(at(16 * 1024 - base), { status: 422 }) : json({})));
  assert.deepEqual(r3.r.failed.diagnostic.errorTypes, ["file_too_large"]);
  const r4 = await falRun((url, init) => (init.method === "POST" ? new Response(at(16 * 1024 - base + 1), { status: 422 }) : json({})));
  assert.equal(r4.r.failed.diagnostic.body, "too-large");
  // a test double without a stream (text() only): not read at all
  const noStream = { ok: false, status: 422, headers: new Headers(), text: async () => JSON.stringify({ detail: [{ type: "file_too_large", msg: KEY }] }) };
  const r5 = await falRun((url, init) => (init.method === "POST" ? noStream : json({})));
  assert.equal(r5.r.failed.diagnostic.body, "unreadable");
  noLeaks(r5.ledger);
});

test("isSafeDiagnostic refuses anything outside the allowlisted shape", () => {
  assert.equal(g.isSafeDiagnostic({ provider: "fal", stage: "result", httpStatus: 422, errorTypes: ["unknown"], fields: [] }), true);
  for (const bad of [
    null, [], { provider: "fal", msg: "x" }, { provider: `fal ${KEY}` }, { errorTypes: ["a", "b", "c", "d"] }, { fields: ["https://x"] }, { stage: "x".repeat(70) },
    { fields: { input: DATA_URI.slice(0, 200) } }, { provider: "openai" }, { stage: "upload2" }, { httpStatus: "422" }, { httpStatus: 42 },
    { requestId: "a/b" }, { billableUnits: "5 units" }, { body: "html" }, { cause: "the model said: secret prompt" }, { retried: true },
    { inferenceSeconds: "28" }, { statusReportsError: "yes" }, Object.create({ provider: "fal" }),
    {}, { stage: "submit" }, { provider: "fal", stage: "submit", errorTypes: ["SecretValue123"] },
    { provider: "fal", stage: "status", providerStatus: "SecretValue123" }, { provider: "fal", stage: "status", statusErrorType: "SecretValue123" },
  ]) {
    assert.equal(g.isSafeDiagnostic(bad), false, JSON.stringify(bad));
  }
});
