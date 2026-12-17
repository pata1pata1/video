// generate approve の --cap-usd は金額の明示が必須（値の省略・空・数値でないものを $1 などにしない。2026-12-16 ユーザー決定）。
// 無課金・通信なし：一時フォルダの案件と無料の mock の plan だけ。API キーの環境変数を消し、本物の remotion/.env の中身は渡さない。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TYPE = path.resolve(HERE, "..");
const REMOTION = path.resolve(process.env.REMOTION_ROOT ?? path.join(TYPE, "..", "..", "remotion"));
const REAL_ENV_FILE = path.join(REMOTION, ".env");
for (const n of Object.keys(process.env)) if (/KEY|TOKEN|SECRET/i.test(n) || /^VIDEO_/.test(n)) delete process.env[n];
const realReadFileSync = fs.readFileSync;
fs.readFileSync = function guarded(p, ...rest) {
  if (typeof p === "string" && path.resolve(p).toLowerCase() === REAL_ENV_FILE.toLowerCase()) return rest.length ? "" : Buffer.alloc(0);
  return realReadFileSync.call(fs, p, ...rest);
};
let fetchCalls = 0;
globalThis.fetch = async () => {
  fetchCalls += 1;
  throw new Error("test isolation: no network");
};

const { aiDrama, loadGeneration } = await import("../scripts/lib/engine.mjs");
const { createPlan } = await loadGeneration();

const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "ad-cap-"));
test.after(() => {
  fs.readFileSync = realReadFileSync;
  fs.rmSync(root, { recursive: true, force: true });
});

async function cli(...args) {
  const out = [];
  const [log, err] = [console.log, console.error];
  console.log = (...a) => out.push(a.join(" "));
  console.error = (...a) => out.push(a.join(" "));
  try {
    return { code: await aiDrama.runAiDramaCli([...args, "--project=p", `--projects-root=${root}`]), out: out.join("\n") };
  } catch (e) {
    return { code: 1, out: `${out.join("\n")}\n${e.message}` };
  } finally {
    console.log = log;
    console.error = err;
  }
}

test("approve: --cap-usd must be written out; a bare flag, an empty value or a non-number is refused and nothing is recorded", async () => {
  fs.mkdirSync(path.join(root, "ai-drama"), { recursive: true });
  fs.cpSync(path.join(TYPE, "_shared"), path.join(root, "ai-drama", "_shared"), { recursive: true });
  const made = await cli("new", `--from=${path.join(TYPE, "_shared", "drama.example.json")}`);
  assert.equal(made.code, 0, made.out);
  const dir = path.join(root, "ai-drama", "p");
  const genDir = path.join(dir, "input", "generation");
  fs.mkdirSync(genDir, { recursive: true });
  const catalog = JSON.parse(realReadFileSync(path.join(TYPE, "_shared", "models.json"), "utf8"));
  const plan = createPlan([{ id: "S01", model: "mock-i2v", prompt: "x", seconds: 1, output: path.join(dir, "assets", "clips", "S01-take1.mp4") }], catalog);
  assert.deepEqual(plan.blockers, []);
  const file = path.join(genDir, "plan-cap.json");
  fs.writeFileSync(file, JSON.stringify(plan, null, 2));
  const approvals = () => fs.readdirSync(genDir).filter((n) => n.startsWith("approval-"));

  for (const arg of ["--cap-usd", "--cap-usd=", "--cap-usd= ", "--cap-usd=abc", "--cap-usd=-1"]) {
    const r = await cli("generate", "approve", `--plan=${file}`, arg, "--note=ユーザーが承認（テスト）");
    assert.equal(r.code, 1, arg);
    assert.match(r.out, /--cap-usd=<USD> is required/, arg);
    assert.deepEqual(approvals(), [], `${arg}: nothing recorded`);
  }
  const ok = await cli("generate", "approve", `--plan=${file}`, "--cap-usd=0.50", "--note=ユーザーが承認（テスト）");
  assert.equal(ok.code, 0, ok.out);
  const [a] = approvals();
  assert.equal(JSON.parse(realReadFileSync(path.join(genDir, a), "utf8")).capUsd, 0.5);
  // since the project budget (2026-12-17) a plan is approved only as input/generation/plan-*.json (the budget counts those)
  const other = path.join(genDir, "custom.json");
  fs.copyFileSync(file, other);
  fs.rmSync(path.join(genDir, a));
  const refused = await cli("generate", "approve", `--plan=${other}`, "--cap-usd=0", "--note=ユーザーが承認（テスト）");
  assert.equal(refused.code, 1, refused.out);
  assert.match(refused.out, /the plan must be input\/generation\/plan-\*\.json/);
  assert.deepEqual(approvals(), [], "nothing recorded");
});

test("ai-drama has a project budget since 2026-12-17 (user decision): never set automatically, set only with an explicit amount and note", async () => {
  const budgetFile = path.join(root, "ai-drama", "p", "input", "generation", "budget.json");
  const status = await cli("generate", "status");
  assert.match(status.out, /project budget: not set/);
  assert.ok(!fs.existsSync(budgetFile), "not created by status");
  for (const arg of ["--cap-usd", "--cap-usd=", "--cap-usd=abc"]) {
    const r = await cli("generate", "budget", arg, "--note=ユーザーが承認（テスト）");
    assert.equal(r.code, 1, arg);
    assert.ok(!fs.existsSync(budgetFile), arg);
  }
  assert.equal((await cli("generate", "budget", "--cap-usd=1")).code, 1, "a note is required");
  const ok = await cli("generate", "budget", "--cap-usd=1", "--note=ユーザーが承認（テスト）");
  assert.equal(ok.code, 0, ok.out);
  assert.equal(JSON.parse(realReadFileSync(budgetFile, "utf8")).capUsd, 1);
});

test("isolation: no network call", () => {
  assert.equal(fetchCalls, 0);
});
