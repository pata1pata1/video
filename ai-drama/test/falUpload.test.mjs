// fal の公式アップロード方式（inputTransport: "upload"、2026-12-18 ユーザー承認）を、通信なし・無課金で確かめる。
// 偽の fetch だけを使い、実際の fal には一切つながない。キーは偽の値だけ。
// 確かめること：キーを送るのは rest.fal.ai と queue.fal.run だけ・アップロード先は https の fal のホストだけ・リダイレクトなし・
// 保存期限 24 時間・X-Fal-Store-IO: 0・台帳にアップロード URL／ファイル URL／キーを残さない・送信方式が計画と承認に結び付く・
// アップロードの途中で止まったら「非課金」と断定しない・既存のデータ URI 方式は変わらない。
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
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ad-upl-"));
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NOW = new Date("2026-12-18T12:00:00Z");
const KEY = "0a1b2c3d-1111-2222-3333-444455556666:00112233445566778899aabbccddeeff"; // fal-shaped fake key
const RID = "01a2aaaa-dc68-7db0-8e55-1c925ea470b6";
const INITIATE = "https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3";
const QUEUE = "https://queue.fal.run/fal-ai/kling-video/requests";
const SUBMIT = "https://queue.fal.run/fal-ai/kling-video/lipsync/audio-to-video";
const PUT_SIG = "X-Goog-Signature=feedface0123";
const uploadUrl = (k) => `https://v3b.fal.media/files/upload/${k}-tmp?${PUT_SIG}`;
const fileUrl = (k) => `https://v3b.fal.media/files/b/0a98f887/${k}-Yb6L`;

const lipsync = (extra = {}) => ({
  provider: "fal", model: "fal-ai/kling-video/lipsync/audio-to-video", kind: "lipsync", unit: "second", usdPerUnit: 0.014, unitStep: 5,
  priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: "2026-12-17", enabled: true,
  inputs: ["video", "audio"], fieldMap: { video: "video_url", audio: "audio_url" }, inputTransport: "upload", ...extra,
});
const catalog = (extra = {}) => ({
  models: {
    "fal-lipsync": lipsync(extra),
    "paid-i2v": {
      provider: "fal", model: "fal-ai/kling-video/v3/pro/image-to-video", kind: "i2v", unit: "second", usdPerUnit: 0.112,
      priceStatus: "official", priceSource: "https://fal.ai/x", priceCheckedAt: "2026-12-15", enabled: true,
      inputs: ["prompt", "image"], fieldMap: { prompt: "prompt", image: "start_image_url", seconds: "duration" }, secondsAsString: true,
      secondsOptions: [5, 10], fixed: { generate_audio: false },
    },
    "mock-i2v": { provider: "mock", model: "local-ffmpeg", kind: "i2v", unit: "second", inputs: ["prompt"], fieldMap: {} },
  },
});
const approve = (plan, cap = 1) => ({ planDigest: plan.digest, capUsd: cap, approvedBy: "user", approvedAt: NOW.toISOString() });
const json = (body, { status = 200, headers = {} } = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const hdr = (h, name) => {
  if (!h) return undefined;
  const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? h[k] : undefined;
};

async function realMp4() {
  const d = tmp();
  const out = path.join(d, "m.mp4");
  const cat = catalog();
  const plan = g.createPlan([{ id: "M", model: "mock-i2v", prompt: "p", seconds: 1, output: out }], cat, { now: NOW });
  await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW });
  return fs.readFileSync(out);
}
const MP4 = await realMp4();

/** Inputs named like a real project's files (a person's name in the file name must never be sent). */
function inputs(dir) {
  const video = path.join(dir, "ゆたてぃ-L1-take1.mp4");
  const audio = path.join(dir, "ゆたてぃ-L1.wav");
  fs.writeFileSync(video, MP4);
  fs.writeFileSync(audio, Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4000, 7)]));
  return { video, audio };
}

/** One lip-sync job with a fake fetch -> { r, ledger, ledgerFile, calls, plan }. answer(url, init, calls) may return undefined for the defaults. */
async function run(answer = () => undefined, { cat = catalog() } = {}) {
  const d = tmp();
  const { video, audio } = inputs(d);
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers ?? null, redirect: init.redirect, body: init.body });
    const own = await answer(url, init, calls);
    if (own) return own;
    if (url === INITIATE) {
      const k = JSON.parse(init.body).file_name.split(".")[0];
      return json({ upload_url: uploadUrl(k), file_url: fileUrl(k) });
    }
    if (init.method === "PUT") return new Response(null, { status: 200 });
    if (url === SUBMIT) return json({ request_id: RID });
    if (url === `${QUEUE}/${RID}/status`) return json({ status: "COMPLETED" });
    if (url === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/files/out/lip.mp4" } });
    if (url === "https://v3.fal.media/files/out/lip.mp4") return new Response(MP4, { headers: { "content-type": "video/mp4" } });
    throw new Error(`unexpected ${init.method ?? "GET"} ${url}`);
  };
  const plan = g.createPlan([{ id: "L1", model: "fal-lipsync", video, audio, seconds: 4.04, output: path.join(d, "out", "L1-lipsync.mp4") }], cat, { now: NOW });
  const ledgerFile = path.join(d, "l.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
  return { r, ledgerFile, ledger: fs.readFileSync(ledgerFile, "utf8"), calls, plan };
}
const noLeaks = (text) => {
  for (const s of [KEY, "00112233445566778899", PUT_SIG, "feedface", "/files/", "0a98f887", "data:", "base64", "ゆたてぃ", "v3b.fal.media", "evil", "user:pw"]) assert.ok(!text.includes(s), `leaked: ${s}`);
};

test("upload: initiate (key, 24 h expiry, generic name) -> PUT (no key) for each input -> one submit with the file URLs (Store-IO 0, 24 h) -> result", async () => {
  const { r, ledger, ledgerFile, calls } = await run();
  assert.equal(r.ok, true, JSON.stringify(r.failed));
  // each input: initiate, then its PUT (the input order is the engine's); then one submit
  const order = calls.filter((c) => c.url === INITIATE).map((c) => JSON.parse(c.body).file_name.split(".")[0]);
  assert.deepEqual([...order].sort(), ["audio", "video"]);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.split("?")[0]}`), [
    `POST ${INITIATE.split("?")[0]}`, `PUT ${uploadUrl(order[0]).split("?")[0]}`,
    `POST ${INITIATE.split("?")[0]}`, `PUT ${uploadUrl(order[1]).split("?")[0]}`,
    `POST ${SUBMIT}`, `GET ${QUEUE}/${RID}/status`, `GET ${QUEUE}/${RID}`, "GET https://v3.fal.media/files/out/lip.mp4",
  ]);
  // the key goes only to rest.fal.ai and queue.fal.run; never to the storage or the download
  for (const c of calls) {
    const host = new URL(c.url).hostname;
    const auth = hdr(c.headers, "authorization");
    if (host === "rest.fal.ai" || host === "queue.fal.run") assert.equal(auth, `Key ${KEY}`, c.url);
    else assert.equal(auth, undefined, `no key to ${host}`);
    // no redirects with the key or for the upload; the result download checks each redirect itself ("manual")
    assert.equal(c.redirect, c.url.startsWith("https://v3.fal.media/files/out/") ? "manual" : "error", `redirects: ${c.url}`);
  }
  // initiate: 24 h expiry on the stored input, a generic file name (not the local one), the type
  const inits = calls.filter((c) => c.url === INITIATE);
  for (const c of inits) assert.deepEqual(JSON.parse(hdr(c.headers, "x-fal-object-lifecycle-preference")), { expiration_duration_seconds: 86400 });
  const bodies = Object.fromEntries(inits.map((c) => { const b = JSON.parse(c.body); return [b.file_name, b.content_type]; }));
  assert.deepEqual(bodies, { "video.mp4": "video/mp4", "audio.wav": "audio/wav" });
  // PUT: the checked bytes, their type
  const putVideo = calls.find((c) => c.method === "PUT" && c.url.startsWith(uploadUrl("video").split("?")[0]));
  assert.equal(hdr(putVideo.headers, "content-type"), "video/mp4");
  assert.ok(Buffer.from(putVideo.body).equals(MP4));
  // submit: the file URLs (no data URI), not kept in fal's request history, outputs expire after 24 h
  const submit = calls.find((c) => c.url === SUBMIT);
  assert.deepEqual(JSON.parse(submit.body), { video_url: fileUrl("video"), audio_url: fileUrl("audio") });
  assert.equal(hdr(submit.headers, "x-fal-store-io"), "0");
  assert.deepEqual(JSON.parse(hdr(submit.headers, "x-fal-object-lifecycle-preference")), { expiration_duration_seconds: 86400 });
  // ledger: one job-uploaded per input (size and sha256 only), no URL / key / file name
  const up = g.readLedger(ledgerFile).filter((e) => e.event === "job-uploaded");
  assert.deepEqual(Object.fromEntries(up.map((e) => [e.input, [e.bytes, e.expiresInSeconds]])), { video: [MP4.length, 86400], audio: [4004, 86400] });
  assert.ok(up.every((e) => /^[0-9a-f]{64}$/.test(e.sha256)));
  noLeaks(ledger);
  assert.doesNotMatch(ledger, /https?:\/\//, "no URL in the ledger");
  const parsed = audit.parseGenerationLedger(ledger);
  assert.deepEqual(parsed.problems, []);
  assert.equal(audit.ledgerOpenItems(parsed.entries).unsettled.length, 0);
  assert.deepEqual(audit.findSecrets(ledger, [KEY]), []);
});

test("upload: the transport is part of the plan (digest, model hash); an approval of the data-URI plan does not run the upload plan", () => {
  const d = tmp();
  const { video, audio } = inputs(d);
  const job = [{ id: "L1", model: "fal-lipsync", video, audio, seconds: 4.04, output: path.join(d, "o.mp4") }];
  const up = catalog();
  const data = catalog({ inputTransport: undefined });
  const pUp = g.createPlan(job, up, { now: NOW, planId: "same" });
  const pData = g.createPlan(job, data, { now: NOW, planId: "same" });
  assert.deepEqual(pUp.blockers, []);
  assert.equal(pUp.estimate.items[0].inputTransport, "upload");
  assert.equal("inputTransport" in pData.estimate.items[0], false, "the default (data) adds nothing: older plans keep their digest");
  assert.notEqual(pUp.digest, pData.digest);
  assert.notEqual(g.modelHash(up.models["fal-lipsync"]), g.modelHash(data.models["fal-lipsync"]));
  assert.equal(pUp.estimate.totalUsd, 0.07, "4.04 s -> 5 s step x $0.014");
  // the data-URI plan, approved, checked against a catalog that now says upload: refused
  assert.equal(g.checkApproval(pData, approve(pData), [], { catalog: up, now: NOW }).ok, false);
  assert.equal(g.checkApproval(pUp, approve(pUp), [], { catalog: up, now: NOW }).ok, true);
  // unknown transports and upload outside fal are blockers
  assert.match(g.createPlan(job, catalog({ inputTransport: "ftp" }), { now: NOW }).blockers.join(), /unknown inputTransport/);
  assert.match(g.createPlan(job, catalog({ provider: "replicate" }), { now: NOW }).blockers.join(), /only for fal/);
});

test("upload: bad storage URLs are refused before any byte is sent (https, fal host, no user / password; the file URL without query)", async () => {
  const bad = [
    { upload_url: "http://v3b.fal.media/files/upload/x" },
    { upload_url: "https://evil.example.com/upload/x" },
    { upload_url: "https://v3b.fal.media.evil.com/upload/x" },
    { upload_url: "https://user:pw@v3b.fal.media/upload/x" },
    { upload_url: "https://fal.media/upload/x" },
    { upload_url: "https://v3b.fal.media:8443/upload/x" },
    { upload_url: 42 },
    { upload_url: "https://@v3b.fal.media/upload/x" },
    { upload_url: " https://@v3b.fal.media/upload/x" },
    { file_url: "https://v3b.fal.media/files/b/x\n" },
    { upload_url: "https://V3B.FAL.MEDIA.evil.com/upload/x" },
    { upload_url: "https://127.0.0.1/upload/x" },
    { file_url: "https://v3b.fal.media/files/b/x?" },
    { file_url: "https://v3b.fal.media/files/b/x#" },
    { file_url: "https://v3b.fal.media/files/b/x?token=abc" },
    { file_url: "https://v3b.fal.ai/files/b/x" },
    { file_url: "http://v3b.fal.media/files/b/x" },
    { file_url: null },
  ];
  for (const b of bad) {
    const { r, calls, ledger } = await run((url, init) => {
      if (url !== INITIATE) return undefined;
      const k = JSON.parse(init.body).file_name.split(".")[0];
      return json({ upload_url: uploadUrl(k), file_url: fileUrl(k), ...b });
    });
    assert.equal(r.ok, false, JSON.stringify(b));
    assert.equal(calls.filter((c) => c.method === "PUT").length, 0, `no bytes sent: ${JSON.stringify(b)}`);
    assert.equal(calls.filter((c) => c.url === SUBMIT).length, 0);
    assert.match(r.failed.error, /not (an allowed fal storage URL|a URL)/);
    assert.equal(r.failed.billed, "unknown (uploaded, not submitted)", "storage price not stated: never 'not billed'");
    assert.equal(r.failed.diagnostic.stage, "upload");
    noLeaks(ledger);
    noLeaks(r.failed.error);
    assert.doesNotMatch(ledger, /https?:\/\//);
    assert.ok(!r.failed.error.includes("token=abc") && !r.failed.error.includes("user:pw"));
  }
});

test("upload failures: initiate / PUT errors and no answer stop before the submit, with a safe diagnostic; billed stays unknown; nothing retried", async () => {
  const cases = [
    { name: "initiate 401", answer: (url) => (url === INITIATE ? json({ detail: `bad key ${KEY}` }, { status: 401 }) : undefined), status: 401 },
    { name: "initiate no answer", answer: (url) => { if (url === INITIATE) throw new Error(`ECONNRESET ${KEY}`); }, status: null },
    { name: "PUT 403", answer: (url, init) => (init.method === "PUT" ? new Response(`<Error>${PUT_SIG}</Error>`, { status: 403 }) : undefined), status: 403 },
    { name: "PUT no answer", answer: (url, init) => { if (init.method === "PUT") throw new Error(`socket hang up ${url}`); }, status: null },
    { name: "audio PUT 500 (video already stored)", answer: (url, init, calls) => (init.method === "PUT" && calls.filter((c) => c.method === "PUT").length === 2 ? new Response("x", { status: 500 }) : undefined), status: 500 },
  ];
  for (const c of cases) {
    const { r, calls, ledger, ledgerFile } = await run(c.answer);
    assert.equal(r.ok, false, c.name);
    assert.equal(calls.filter((x) => x.url === SUBMIT).length, 0, `${c.name}: no submit`);
    assert.equal(calls.filter((x) => x.url === INITIATE).length <= 2 && calls.filter((x) => x.method === "PUT").length <= 2, true, `${c.name}: one attempt each`);
    assert.equal(r.failed.billed, "unknown (uploaded, not submitted)", c.name);
    assert.equal(r.failed.diagnostic.stage, "upload", c.name);
    assert.equal(r.failed.diagnostic.httpStatus, c.status, c.name);
    assert.ok(g.isSafeDiagnostic(r.failed.diagnostic));
    noLeaks(ledger);
    noLeaks(r.failed.error);
    // unsettled (blocks the next paid job until a person checks the dashboard); the cleanup audit agrees
    assert.equal(g.unsettledJobs(g.readLedger(ledgerFile)).length, 1, c.name);
    const parsed = audit.parseGenerationLedger(ledger);
    assert.deepEqual(parsed.problems, [], c.name);
    assert.equal(audit.ledgerOpenItems(parsed.entries).unsettled.length, 1, c.name);
  }
});

test("upload: a submit that gets no answer after the upload is 'sent, no answer'; the stored files are recorded without their URLs", async () => {
  const { r, ledger, ledgerFile } = await run((url) => { if (url === SUBMIT) throw new Error("socket hang up"); });
  assert.equal(r.failed.billed, "unknown (sent, no answer)");
  assert.equal(g.readLedger(ledgerFile).filter((e) => e.event === "job-uploaded").length, 2);
  noLeaks(ledger);
});

test("data transport (default) is unchanged: data URI in the submit, no storage call; the submit carries Store-IO 0 and the 24 h output expiry", async () => {
  const d = tmp();
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers, body: init.body });
    if (init.method === "POST") return json({ request_id: RID });
    if (url.endsWith("/status")) return json({ status: "COMPLETED" });
    if (url === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/o.mp4" } });
    return new Response(MP4, { headers: { "content-type": "video/mp4" } });
  };
  const img = path.join(d, "ref.png");
  fs.writeFileSync(img, Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"));
  const cat = catalog();
  const plan = g.createPlan([{ id: "S1", model: "paid-i2v", prompt: "p", image: img, seconds: 5, output: path.join(d, "o.mp4") }], cat, { now: NOW });
  assert.equal("inputTransport" in plan.estimate.items[0], false);
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile: path.join(d, "l.jsonl"), now: NOW, allowPaid: true, fetchImpl, readKey: () => KEY, pollMs: 1 });
  assert.equal(r.ok, true, JSON.stringify(r.failed));
  assert.equal(calls.filter((c) => c.url.startsWith("https://rest.fal.ai")).length, 0);
  const submit = calls.find((c) => c.method === "POST");
  assert.match(JSON.parse(submit.body).start_image_url, /^data:image\/png;base64,/);
  assert.equal(hdr(submit.headers, "x-fal-store-io"), "0");
  assert.deepEqual(JSON.parse(hdr(submit.headers, "x-fal-object-lifecycle-preference")), { expiration_duration_seconds: 86400 });
  assert.equal(g.readLedger(path.join(d, "l.jsonl")).filter((e) => e.event === "job-uploaded").length, 0);
});

test("the expiry is fixed at 24 hours (not a setting) and every model in both catalogs uses a known transport", async () => {
  assert.equal(g.FAL_STORAGE_EXPIRATION_SECONDS, 86400);
  assert.deepEqual([...g.INPUT_TRANSPORTS], ["data", "upload"]);
  for (const type of ["ai-drama", "ai-drama-short"]) {
    const models = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "..", type, "_shared", "models.json"), "utf8")).models;
    for (const [k, m] of Object.entries(models)) {
      assert.ok(m.inputTransport === undefined || g.INPUT_TRANSPORTS.includes(m.inputTransport), `${type} ${k}`);
      if (m.inputTransport === "upload") assert.equal(m.provider, "fal", `${type} ${k}`);
    }
    assert.equal(models["fal-kling-lipsync"].inputTransport, "upload", `${type}: Kling LipSync sends its files by upload`);
  }
});

test("fal results are downloaded only from fal's file hosts; each redirect is checked (https, fal host, at most 3)", async () => {
  const result = (url) => (u) => (u === `${QUEUE}/${RID}` ? json({ video: { url } }) : undefined);
  for (const bad of ["https://evil.example.com/o.mp4", "https://169.254.169.254/latest", "https://fal.media.evil.com/o.mp4", "https://user@v3.fal.media/o.mp4"]) {
    const { r, calls, ledger } = await run(result(bad));
    assert.equal(r.ok, false, bad);
    assert.match(r.failed.error, /not on the provider's file host/, bad);
    assert.ok(!calls.some((c) => c.url === bad), `not fetched: ${bad}`);
    assert.equal(r.failed.billed, "unknown", "the job was accepted: billing stays unknown");
    noLeaks(ledger);
    assert.ok(!ledger.includes("169.254"));
  }
  // a redirect to another host / to http is refused; one inside fal.media is followed
  for (const [loc, ok] of [["https://evil.example.com/x.mp4", false], ["http://v3.fal.media/x.mp4", false], ["https://v3b.fal.media/files/out/y.mp4", true]]) {
    const { r, calls } = await run((u) => {
      if (u === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/files/out/r.mp4" } });
      if (u === "https://v3.fal.media/files/out/r.mp4") return new Response(null, { status: 302, headers: { location: loc } });
      if (u === "https://v3b.fal.media/files/out/y.mp4") return new Response(MP4, { headers: { "content-type": "video/mp4" } });
      return undefined;
    });
    assert.equal(r.ok, ok, loc);
    if (!ok) {
      assert.match(r.failed.error, /redirected outside the provider's file host/);
      assert.ok(!calls.some((c) => c.url === loc), `not fetched: ${loc}`);
    }
  }
  // a redirect loop stops after 3 hops
  const { r: loop, calls: lc } = await run((u) => {
    if (u === `${QUEUE}/${RID}`) return json({ video: { url: "https://v3.fal.media/files/out/a.mp4" } });
    if (u.startsWith("https://v3.fal.media/files/out/")) return new Response(null, { status: 302, headers: { location: `https://v3.fal.media/files/out/${Math.random()}.mp4` } });
    return undefined;
  });
  assert.equal(loop.ok, false);
  assert.match(loop.failed.error, /redirected more than 3 times/);
  assert.ok(lc.filter((c) => c.url.startsWith("https://v3.fal.media/files/out/")).length <= 4);
});

test("local problems stop before anything is sent (not 'uploaded'); the local path never reaches the ledger", async () => {
  // an input type the engine cannot send: refused before sending(), no call, not billed
  const d = tmp();
  const { audio } = inputs(d);
  const odd = path.join(d, "ゆたてぃ-L1.avi");
  fs.writeFileSync(odd, MP4);
  const cat = catalog();
  const calls = [];
  const plan = g.createPlan([{ id: "L1", model: "fal-lipsync", video: odd, audio, seconds: 4, output: path.join(d, "o.mp4") }], cat, { now: NOW });
  const ledgerFile = path.join(d, "l.jsonl");
  const r = await g.runApprovedPlan(plan, approve(plan), { catalog: cat, ledgerFile, now: NOW, allowPaid: true, fetchImpl: async (u) => { calls.push(u); throw new Error("no"); }, readKey: () => KEY, pollMs: 1 });
  assert.equal(r.ok, false);
  assert.equal(calls.length, 0, "nothing sent");
  assert.equal(r.failed.billed, "no (not sent)");
  assert.match(r.failed.error, /unsupported input file type \(nothing was sent\)/);
  noLeaks(fs.readFileSync(ledgerFile, "utf8"));
  // an input changed / removed after the approval: a fixed text, no path
  for (const change of ["edit", "remove"]) {
    const d2 = tmp();
    const { video, audio: a2 } = inputs(d2);
    const p2 = g.createPlan([{ id: "L1", model: "fal-lipsync", video, audio: a2, seconds: 4, output: path.join(d2, "o.mp4") }], cat, { now: NOW });
    if (change === "edit") fs.appendFileSync(video, "x");
    else fs.rmSync(video);
    const lf = path.join(d2, "l.jsonl");
    // the approval check before the run already sees it: refused, nothing sent; the local message may name the local
    // file for the user, the ledger never does
    let sent = 0;
    await assert.rejects(g.runApprovedPlan(p2, approve(p2), { catalog: cat, ledgerFile: lf, now: NOW, allowPaid: true, fetchImpl: async () => { sent++; throw new Error("no"); }, readKey: () => KEY }), /input files changed since the estimate/);
    assert.equal(sent, 0);
    if (fs.existsSync(lf)) noLeaks(fs.readFileSync(lf, "utf8"));
  }
});
