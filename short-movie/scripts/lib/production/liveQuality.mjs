// @ts-check
// 本人が撮った実写のショート（content-ops の live-short、x-clip-narration で作る）の公開前の品質ゲート（QUALITY_GATE、live-v1。2026-12-11 セット06）。
// 主役は本人の顔と声。見るのは「本人の撮影の確認」「出典」「冒頭のタイトル」「話している間の字幕」「字幕の長さ」「無音が残っていないか」「尺」「音量」。
// 編集のしかたは content-ops の workspaces/yuta-live/creative-rules.md 1章「実写の編集のしかた」・scripts/live-edit.mjs。基準を下げて通さない。

import { execFileSync } from "node:child_process";

export const LIVE_QUALITY_RULES = {
  version: "live-v1",
  duration: { ideal: [20, 60], max: 90 },
  /** タイトル（style: title）を出し始める秒の上限。 */
  titleAtMax: 0.5,
  /** 話している時間のうち字幕が出ている割合の下限。 */
  captionCoverageMin: 0.9,
  subtitle: { maxCharsPerLine: 12, maxLines: 2 },
  /** これより長い無音（-35 dB）を残さない（冒頭・最後の 0.5 秒は除く）。 */
  silence: { noiseDb: -35, maxSeconds: 1.2 },
  audio: { lufs: [-16, -12], truePeakMax: -1 },
  gate: { overall: 75, critical: 50, floor: 40 },
  maxAttempts: 3,
};
export const LIVE_QUALITY_WEIGHTS = { rights: 10, credit: 10, title: 15, captionCoverage: 20, captionReadability: 15, silence: 15, duration: 5, audioQuality: 10 };
/** 1つでも満点でなければ公開しない項目。 */
const MUST = ["rights", "credit"];
const CRITICAL = ["captionCoverage", "silence", "title"];
const clamp = (/** @type {number} */ n) => Math.max(0, Math.min(100, Math.round(n)));
const chars = (/** @type {string} */ s) => [...String(s ?? "").replace(/\s/g, "")].length;

/**
 * 完成MP4の無音の区間（ffmpeg silencedetect）。
 * @param {string} mp4 @param {number} noiseDb @param {number} minSeconds
 * @returns {{ start: number, end: number }[]}
 */
export function silencesOf(mp4, noiseDb, minSeconds) {
  let out = "";
  try {
    execFileSync("ffmpeg", ["-hide_banner", "-nostats", "-i", mp4, "-af", `silencedetect=noise=${noiseDb}dB:d=${minSeconds}`, "-f", "null", "-"], { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] });
  } catch (e) {
    out = String(/** @type {any} */ (e).stderr ?? "");
  }
  if (!out) out = execFileSync("sh", ["-c", `ffmpeg -hide_banner -nostats -i "${mp4}" -af silencedetect=noise=${noiseDb}dB:d=${minSeconds} -f null - 2>&1`], { encoding: "utf8" });
  const st = [...out.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const en = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  return st.map((s, i) => ({ start: s, end: en[i] ?? Number.POSITIVE_INFINITY }));
}

/**
 * @param {{ script: any, timeline: any, audio: { lufs: number | null, truePeak: number | null } | null, duration: number, silences: { start: number, end: number }[], speechGaps: { start: number, end: number }[], rightsConfirmed: boolean, rightsNote: string }} i
 *   silences：maxSeconds を超える無音。speechGaps：0.4 秒以上の無音（話している区間の外側）
 */
export function scoreLiveQuality(i) {
  const R = LIVE_QUALITY_RULES;
  /** @type {Record<string, { score: number, findings: string[], fixes: string[] }>} */
  const m = {};
  const dur = i.duration;
  m.rights = i.rightsConfirmed ? { score: 100, findings: [], fixes: [] } : { score: 0, findings: [`本人の撮影の確認がない（${i.rightsNote}）`], fixes: ["content-ops で production input --id=source-rights --by=user を記録する"] };
  m.credit = String(i.script.credit ?? "").trim() ? { score: 100, findings: [], fixes: [] } : { score: 0, findings: ["出典（credit）がない"], fixes: ["script の credit に台本の出典を書く"] };
  {
    // 画面の下の黒い帯の要約（layout.band、2026-12-11 本人のショートから学習）があれば、それがタイトルの役
    const band = i.script.layout?.band;
    const t = band?.text || band?.image ? { start: 0, text: String(band.text ?? ""), band: true } : (i.timeline?.cards ?? []).find((/** @type {any} */ c) => c.style === "title");
    const f = [];
    let s = 100;
    if (!t) (s = 0), f.push("タイトル（下の帯の要約 layout.band か style: title）がない");
    else if (t.band) {
      const rows = t.text ? t.text.split("\n") : [];
      if (rows.length > 4 || rows.some((/** @type {string} */ l) => chars(l) > 16)) (s -= 30), f.push(`帯の要約「${rows.join("／")}」が長い（4行・1行16字まで）`);
    }
    else {
      if (Number(t.start) > R.titleAtMax) (s -= 40), f.push(`タイトルが ${t.start} 秒から（${R.titleAtMax} 秒以内）`);
      const lines = String(t.text ?? "").split("\n");
      if (lines.length > 2 || lines.some((l) => chars(l) > R.subtitle.maxCharsPerLine)) (s -= 30), f.push(`タイトル「${String(t.text).replace(/\n/g, "／")}」が長い（2行・1行${R.subtitle.maxCharsPerLine}字まで）`);
    }
    m.title = { score: clamp(s), findings: f, fixes: f.length ? ["0秒から2行の短いタイトルを出す"] : [] };
  }
  {
    // 話している区間 = 全体 − 0.4 秒以上の無音。そのうち lines が出ている割合
    const gaps = [...i.speechGaps].sort((a, b) => a.start - b.start);
    /** @type {[number, number][]} */
    const speech = [];
    let t = 0;
    for (const g of gaps) {
      if (g.start > t) speech.push([t, Math.min(g.start, dur)]);
      t = Math.max(t, g.end);
    }
    if (t < dur) speech.push([t, dur]);
    const lines = (i.script.lines ?? []).map((/** @type {any} */ l) => [Number(l.start), Number(l.end)]);
    let total = 0, covered = 0;
    for (const [a, b] of speech) {
      total += b - a;
      for (const [c, d] of lines) covered += Math.max(0, Math.min(b, d) - Math.max(a, c));
    }
    const share = total > 0 ? Math.min(1, covered / total) : 0;
    const f = [];
    let s = 100;
    if (!lines.length) (s = 0), f.push("字幕（lines）がない");
    else if (share < R.captionCoverageMin) (s -= (R.captionCoverageMin - share) * 300), f.push(`話している時間の ${Math.round(share * 100)}% だけに字幕（${Math.round(R.captionCoverageMin * 100)}% 以上）`);
    m.captionCoverage = { score: clamp(s), findings: f, fixes: f.length ? ["話している間はずっと字幕を出す（live-edit.mjs captions の区切りを見直す）"] : [] };
  }
  {
    const f = [];
    let s = 100;
    for (const l of i.script.lines ?? []) {
      const rows = String(l.text ?? "").split("\n");
      if (rows.length > R.subtitle.maxLines) (s -= 10), f.push(`字幕「${rows.join("／").slice(0, 20)}」が ${rows.length} 行`);
      for (const row of rows) if (chars(row) > R.subtitle.maxCharsPerLine) (s -= 8), f.push(`字幕「${row}」が ${chars(row)} 字（1行${R.subtitle.maxCharsPerLine}字まで）`);
      if (/[、。]/.test(String(l.text))) (s -= 5), f.push(`字幕「${String(l.text).replace(/\n/g, "／")}」に「、」「。」`);
      if (Number(l.end) - Number(l.start) < 0.5) (s -= 5), f.push(`字幕「${String(l.text).replace(/\n/g, "／")}」が ${(Number(l.end) - Number(l.start)).toFixed(2)} 秒だけ`);
    }
    m.captionReadability = { score: clamp(s), findings: f.slice(0, 10), fixes: f.length ? ["1枚2行・1行12字まで、0.5秒以上出す"] : [] };
  }
  {
    const inner = i.silences.filter((x) => x.end > 0.5 && x.start < dur - 0.5);
    const f = inner.map((x) => `${x.start.toFixed(1)}〜${Math.min(x.end, dur).toFixed(1)} 秒に ${(Math.min(x.end, dur) - x.start).toFixed(1)} 秒の無音`);
    m.silence = { score: clamp(100 - inner.length * 30), findings: f, fixes: f.length ? ["live-edit.mjs cut で無音を詰める（--drop で言い直しも切る）"] : [] };
  }
  {
    const [lo, hi] = R.duration.ideal;
    const f = [];
    let s = 100;
    if (!(dur > 0)) (s = 0), f.push("尺が分からない");
    else if (dur < lo) (s -= (lo - dur) * 5), f.push(`${dur.toFixed(1)} 秒（${lo}〜${hi} 秒）`);
    else if (dur > hi) (s -= (dur - hi) * (dur > R.duration.max ? 4 : 2)), f.push(`${dur.toFixed(1)} 秒（${lo}〜${hi} 秒、${R.duration.max} 秒まで）`);
    m.duration = { score: clamp(s), findings: f, fixes: f.length ? ["台本の段落を絞る（撮り直しは本人）"] : [] };
  }
  {
    const f = [];
    let s = 100;
    const a = i.audio;
    if (!a || a.lufs === null) (s = 40), f.push("完成MP4の音量を測れない");
    else {
      if (a.lufs < R.audio.lufs[0] || a.lufs > R.audio.lufs[1]) (s -= 30), f.push(`音量 ${a.lufs} LUFS（${R.audio.lufs[0]}〜${R.audio.lufs[1]}）`);
      if (a.truePeak !== null && a.truePeak > R.audio.truePeakMax) (s -= 30), f.push(`True Peak ${a.truePeak} dBTP（${R.audio.truePeakMax} 以下）`);
    }
    m.audioQuality = { score: clamp(s), findings: f, fixes: f.length ? ["encode をやり直す（template.json の音量）"] : [] };
  }
  const W = LIVE_QUALITY_WEIGHTS;
  const scores = Object.fromEntries(Object.keys(W).map((k) => [k, m[k].score]));
  const overallQuality = clamp(Object.entries(W).reduce((a, [k, w]) => a + w * scores[k], 0) / Object.values(W).reduce((a, b) => a + b, 0));
  const blocking = [];
  if (overallQuality < R.gate.overall) blocking.push(`overallQuality ${overallQuality} < ${R.gate.overall}`);
  for (const k of MUST) if (scores[k] < 100) blocking.push(`${k}：${m[k].findings.join("・")}`);
  for (const k of CRITICAL) if (scores[k] < R.gate.critical) blocking.push(`${k} ${scores[k]} < ${R.gate.critical}`);
  for (const [k, v] of Object.entries(scores)) if (v < R.gate.floor && !MUST.includes(k) && !CRITICAL.includes(k)) blocking.push(`${k} ${v} < ${R.gate.floor}`);
  return { rulesVersion: R.version, gate: blocking.length ? "fail" : "pass", overallQuality, scores, blocking, metrics: m };
}
