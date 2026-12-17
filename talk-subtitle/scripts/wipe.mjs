// ワイプ型の合成（セット06 横長の撮影版、2026-12-17 ユーザー指示）：背景＝題材の映像・画像（全画面）、
// 話し手の映像は右下に小さく（画面の約6分の1）、冒頭と締めだけ話し手を全画面。音声は話し手の映像のまま。
// 使い方：node scripts/wipe.mjs --project=<id> [--plan=input/wipe-plan.json] [--out=intermediate/cut-wipe.mp4]
// wipe-plan.json = { "full": [[start,end],...], "scenes": [{ "start", "end", "src": "input/…png|mp4", "from"?: 秒 }],
//   "wipe"?: { "w": 522, "x": 746, "bottom": 112, "border": 4 } }  時刻は cut.mp4（カット後）の秒。
// 字幕は後の render が全画面に焼き込む（この出力を cut.mp4 として使う。元の cut.mp4 は cut-speaker.mp4 に控える）。
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const id = arg("project"); if (!id) { console.error("--project=<id>"); process.exit(1); }
const P = path.resolve("projects", id);
const plan = JSON.parse(fs.readFileSync(path.join(P, arg("plan", "input/wipe-plan.json")), "utf8"));
const speaker = path.join(P, arg("speaker", "intermediate/cut-speaker.mp4"));
const out = path.join(P, arg("out", "intermediate/cut-wipe.mp4"));
const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,r_frame_rate,codec_type:format=duration", "-of", "json", speaker]).toString());
const v = probe.streams.find((s) => s.codec_type === "video"); const W = v.width, H = v.height, D = Number(probe.format.duration);
const wp = { w: Math.round(W * 0.408), x: null, bottom: Math.round(H * 0.155), border: 4, margin: 12, ...(plan.wipe ?? {}) };
const ww = wp.w - (wp.w % 2), wh = Math.round((ww * H) / W / 2) * 2;
const wx = wp.x ?? W - ww - wp.margin, wy = H - wp.bottom - wh;
const inputs = ["-i", speaker]; const f = [`color=c=#0b0e14:s=${W}x${H}:r=30:d=${D.toFixed(3)}[base0]`];
let last = "base0";
plan.scenes.forEach((s, i) => {
  const src = path.join(P, s.src); const isImg = /\.(png|jpe?g)$/i.test(src); const dur = s.end - s.start;
  if (isImg) inputs.push("-loop", "1", "-t", dur.toFixed(3), "-i", src); else inputs.push("-ss", String(s.from ?? 0), "-t", dur.toFixed(3), "-stream_loop", "-1", "-i", src);
  const n = i + 1;
  f.push(`[${n}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,format=yuv420p,setpts=PTS-STARTPTS+${s.start}/TB[s${n}]`);
  f.push(`[${last}][s${n}]overlay=eof_action=pass:enable='between(t,${s.start},${s.end})'[b${n}]`); last = `b${n}`;
});
const fullExpr = (plan.full ?? []).map(([a, b]) => `between(t,${a},${b})`).join("+") || "0";
f.push(`[0:v]split=2[spf][spw]`);
f.push(`[spw]scale=${ww - 2 * wp.border}:${wh - 2 * wp.border},pad=${ww}:${wh}:${wp.border}:${wp.border}:white[wip]`);
f.push(`[${last}][wip]overlay=${wx}:${wy}:enable='not(${fullExpr})'[w1]`);
f.push(`[w1][spf]overlay=0:0:enable='${fullExpr}'[vout]`);
const fs2 = path.join(P, "intermediate", "wipe-filter.txt"); fs.writeFileSync(fs2, f.join(";\n"));
execFileSync("ffmpeg", ["-v", "error", "-y", ...inputs, "-/filter_complex", fs2, "-map", "[vout]", "-map", "0:a", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "copy", "-t", D.toFixed(3), out], { stdio: "inherit" });
console.log(`wipe: ${out}（${W}x${H}、${D.toFixed(2)}秒、ワイプ ${ww}x${wh} @ ${wx},${wy}、場面 ${plan.scenes.length}）`);
