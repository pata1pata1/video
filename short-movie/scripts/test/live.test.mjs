// 本人の実写（live-short）の品質ゲート live-v1 の採点（node --test scripts/test/live.test.mjs）。2026-12-11。ffmpeg は使わない（無音の区間を直接渡す）
import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreLiveQuality } from "../lib/production/liveQuality.mjs";

const base = () => ({
  script: { credit: "出典：テスト", lines: [{ start: 0, end: 10, text: "犬1頭にかかるお金" }, { start: 10, end: 30, text: "1年で41万円です" }] },
  timeline: { cards: [{ style: "title", text: "犬1頭に\n年41万円", start: 0, end: 30 }] },
  audio: { lufs: -14, truePeak: -1.5 },
  duration: 30,
  silences: [],
  speechGaps: [],
  rightsConfirmed: true,
  rightsNote: "",
});

test("live-v1：そろっていれば pass", () => {
  const q = scoreLiveQuality(base());
  assert.equal(q.gate, "pass");
  assert.equal(q.overallQuality, 100);
});

test("live-v1：本人の撮影の確認・出典がなければ fail、長い無音・字幕のない話は止める", () => {
  assert.equal(scoreLiveQuality({ ...base(), rightsConfirmed: false }).gate, "fail");
  assert.equal(scoreLiveQuality({ ...base(), script: { ...base().script, credit: "" } }).gate, "fail");
  const gaps = { ...base(), silences: [{ start: 5, end: 7 }, { start: 12, end: 14 }] };
  assert.ok(scoreLiveQuality(gaps).scores.silence < 50);
  assert.equal(scoreLiveQuality(gaps).gate, "fail");
  const bare = { ...base(), script: { ...base().script, lines: [{ start: 0, end: 5, text: "犬" }] } };
  assert.equal(scoreLiveQuality(bare).gate, "fail");
});

test("live-v1：1行12字を超える字幕は減点", () => {
  const long = { ...base(), script: { ...base().script, lines: [{ start: 0, end: 30, text: "一番多かったのは2023年の181件でした" }] } };
  assert.ok(scoreLiveQuality(long).scores.captionReadability < 100);
});
