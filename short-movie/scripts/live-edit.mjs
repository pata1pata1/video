// 本人が撮った実写のショート（content-ops の live-short、セット06 ゆたてぃ）の編集の道具（2026-12-11）。
// テンプレートは x-clip-narration（ナレーションなし・lines に台本どおりの字幕・赤いタイトル・出典）。品質ゲートは live-v1。
// やり方の正本は content-ops の workspaces/yuta-live/creative-rules.md 1章「実写の編集のしかた」。
//
//   node scripts/live-edit.mjs cut --project=<id> --source=<元動画> [--drop=開始-終了,…] [--pad=0.15] [--min-speech=0.35] [--bgm=_shared/bgm/yuta-live-pad-01.wav] [--bgm-below=8]
//       無音（-35 dB・0.4 秒以上）で話している区間を出し、前後 pad 秒を残して詰める。--drop は元動画の秒で切る範囲
//       （言い直しの前のテイク・つぶやき・最後の「はい」やカメラを止める動き）。BGM は声より --bgm-below LU 下で全編に敷く（ゆたてぃ本人のショートは無音がない）。
//       → assets/video/source.mp4（1080×1920・30fps）・intermediate/live-cut.json
//   node scripts/live-edit.mjs transcribe --project=<id>
//       切った動画を文字起こし（共通remotion の video:transcribe）→ intermediate/live-transcript.json。文の区間を表示
//   node scripts/live-edit.mjs captions --project=<id> --band="1行目/2行目/3行目" | --band-image=<画像 1080×612> --credit="出典：…" [--video-up=370] [--caption-y=960]
//       input/live-captions.json（文ごとの字幕の配列。文字起こしの文の数と同じ。台本どおりの正しい言葉・1枚2行・1行12字まで・改行は \n）
//       → input/script.json（live: true）・audio/timeline.json・audio/narration.wav（無音）
// 見た目（2026-12-11、チャンネル @yuta_lasty の本人のショート8本から学習）：字幕は大きく（最大 110px）白文字＋濃い赤の縁、あごの下（captionY 960）。元の動画は 370px 上げて顔を帯の上に。帯は top 1308・縁の赤 #cc2c20・最大 100px（2026-12-11 ユーザーが見本の画像で示した配置「私ならこのバランス」）、
// 1行8字ほどで話す区切りごとに切り替える。画面の下 30%（top 1340）に黒い帯と白い要約（2〜4行）を全編。赤いタイトルを髪の上に置かない
// 元動画は読むだけ（ドライブのファイルを変えない）。

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REMOTION = path.resolve(ROOT, "..", "..", "remotion");
// Windows は npm.cmd を shell 経由で呼ぶ（Node は .cmd を shell なしで起動しない）
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (/** @type {string} */ n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const id = opt("project");
if (!cmd || !id) {
  console.log("使い方: node scripts/live-edit.mjs cut|transcribe|captions --project=<id> …（ファイル先頭のコメント）");
  process.exit(cmd ? 1 : 0);
}
const dir = path.join(ROOT, id);
if (!fs.existsSync(path.join(dir, "project.json"))) throw new Error(`${id} がありません（node scripts/sm.mjs new --project=${id} --template=x-clip-narration）`);
const P = {
  source: path.join(dir, "assets", "video", "source.mp4"),
  cut: path.join(dir, "intermediate", "live-cut.json"),
  transcript: path.join(dir, "intermediate", "live-transcript.json"),
  captions: path.join(dir, "input", "live-captions.json"),
  script: path.join(dir, "input", "script.json"),
  timeline: path.join(dir, "audio", "timeline.json"),
  narration: path.join(dir, "audio", "narration.wav"),
};
const readJson = (/** @type {string} */ f) => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJson = (/** @type {string} */ f, /** @type {any} */ v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
};
const duration = (/** @type {string} */ f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }).trim());
/** @returns {[number, number][]} */
function silences(/** @type {string} */ f, /** @type {number} */ d) {
  const out = execFileSync("sh", ["-c", `ffmpeg -hide_banner -nostats -i "$0" -af silencedetect=noise=-35dB:d=${d} -f null - 2>&1`, f], { encoding: "utf8" });
  const st = [...out.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const en = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  return st.map((s, i) => [s, en[i] ?? Number.POSITIVE_INFINITY]);
}

if (cmd === "cut") {
  const src = opt("source");
  if (!src || !fs.existsSync(src)) throw new Error("--source=<元動画> がありません");
  const pad = Number(opt("pad") ?? 0.15);
  const drops = (opt("drop") ?? "").split(",").filter(Boolean).map((r) => r.split("-").map(Number));
  const dur = duration(src);
  /** @type {[number, number][]} */
  let speech = [];
  let t = 0;
  for (const [a, b] of silences(src, 0.4)) {
    if (a > t) speech.push([t, a]);
    t = b;
  }
  if (t < dur) speech.push([t, dur]);
  // --min-speech：これより短い声は雑音として落とす（既定 0.35 秒。「でも」など短いつなぎの言葉が落ちたら下げる、2026-12-11 台本04）
  speech = speech.filter(([a, b]) => b - a >= Number(opt("min-speech") ?? 0.35));
  /** @type {[number, number][]} */
  let keep = speech.map(([a, b]) => [Math.max(0, a - pad), Math.min(dur, b + pad)]);
  for (const [x, y] of drops) keep = keep.flatMap(([p, q]) => (q <= x || p >= y ? [[p, q]] : /** @type {[number, number][]} */ ([[p, Math.min(q, x)], [Math.max(p, y), q]]).filter(([u, v]) => v - u > 0.3)));
  /** @type {[number, number][]} */
  const merged = [];
  for (const r of keep) {
    const l = merged.at(-1);
    if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  const parts = merged.map(([a, b], i) => `[0:v]trim=${a}:${b},setpts=PTS-STARTPTS[v${i}];[0:a]atrim=${a}:${b},asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st=${(b - a - 0.03).toFixed(3)}:d=0.03[a${i}]`).join(";");
  const bgm = opt("bgm") ? path.resolve(ROOT, /** @type {string} */ (opt("bgm"))) : null;
  if (bgm && !fs.existsSync(bgm)) throw new Error(`BGM がありません：${bgm}（node scripts/make-bgm.mjs --name=yuta-live-pad-01）`);
  let mix = "[ca]anull[ao]";
  const inputs = ["-i", src];
  if (bgm) {
    // 声（切った後の音）と BGM の音量を測って、BGM を声より --bgm-below LU 下に置く
    const lufs = (/** @type {string} */ f, /** @type {string[]} */ pre = []) => Number(/I:\s+(-?[\d.]+) LUFS/.exec(execFileSync("sh", ["-c", `ffmpeg -hide_banner -nostats ${pre.join(" ")} -i "$0" -af ebur128 -f null - 2>&1 | tail -12`, f], { encoding: "utf8" }))?.[1]);
    const keepSec = merged.reduce((a, [x, y]) => a + (y - x), 0);
    const voice = lufs(src);
    const music = lufs(bgm);
    const gain = (voice - Number(opt("bgm-below") ?? 8)) - music;
    inputs.push("-stream_loop", "-1", "-i", bgm);
    mix = `[1:a]atrim=0:${keepSec.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=mono,volume=${gain.toFixed(1)}dB,afade=t=in:d=1,afade=t=out:st=${Math.max(0, keepSec - 1.5).toFixed(3)}:d=1.5[bg];[ca]aformat=sample_rates=48000:channel_layouts=mono[vc];[vc][bg]amix=inputs=2:duration=first:normalize=0[ao]`;
    console.log(`BGM ${path.basename(bgm)}：声 ${voice} LUFS・曲 ${music} LUFS → ${gain.toFixed(1)} dB（声より ${opt("bgm-below") ?? 8} LU 下）`);
  }
  const cat = `${merged.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${merged.length}:v=1:a=1[cv][ca];[cv]scale=1080:1920:flags=lanczos,fps=30[vo];${mix}`;
  fs.mkdirSync(path.dirname(P.source), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...inputs, "-filter_complex", `${parts};${cat}`, "-map", "[vo]", "-map", "[ao]", "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", P.source], { stdio: "inherit" });
  const out = duration(P.source);
  // 声の短い間（字幕を切り替える場所の候補、2026-12-11 字幕のずれ対策）：元の音声で 0.08 秒以上の間を探し、切った後の時間に直す
  /** @type {number[][]} */
  const pauses = [];
  {
    const log = execFileSync("sh", ["-c", `ffmpeg -hide_banner -nostats -i "$0" -af highpass=f=120,silencedetect=noise=-40dB:d=0.08 -f null - 2>&1 | grep -E "silence_(start|end)"`, src], { encoding: "utf8" });
    const ev = [...log.matchAll(/silence_(start|end): ([\d.]+)/g)].map((m) => [m[1], Number(m[2])]);
    let at = 0;
    for (const [a, b] of merged) {
      for (let k = 0; k < ev.length; k++) {
        if (ev[k][0] !== "start") continue;
        const ps = /** @type {number} */ (ev[k][1]), pe = /** @type {number} */ (ev[k + 1]?.[1] ?? dur);
        const x = Math.max(ps, a), y = Math.min(pe, b);
        if (y - x >= 0.08) pauses.push([+(at + x - a).toFixed(3), +(at + y - a).toFixed(3)]);
      }
      at += b - a;
    }
  }
  // 声だけ（BGM なし）の音声：文字起こし用（intermediate/voice.wav、16kHz モノラル）
  {
    const ap = merged.map(([a, b], i) => `[0:a]atrim=${a}:${b},asetpts=PTS-STARTPTS[a${i}]`).join(";");
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", src, "-filter_complex", `${ap};${merged.map((_, i) => `[a${i}]`).join("")}concat=n=${merged.length}:v=0:a=1[ao]`, "-map", "[ao]", "-ar", "16000", "-ac", "1", path.join(dir, "intermediate", "voice.wav")]);
  }
  writeJson(P.cut, { source: path.basename(src), sourceSeconds: +dur.toFixed(3), pad, drops, bgm: bgm ? path.relative(ROOT, bgm) : null, keep: merged.map((r) => r.map((v) => +v.toFixed(3))), seconds: +out.toFixed(3), pauses });
  console.log(`${path.basename(src)} ${dur.toFixed(1)} 秒 → ${out.toFixed(1)} 秒（${merged.length} 区間）→ ${path.relative(ROOT, P.source)}`);
} else if (cmd === "transcribe") {
  const voice = path.join(dir, "intermediate", "voice.wav");
  const input = fs.existsSync(voice) ? voice : P.source;
  execFileSync(NPM, ["run", "-s", "video:transcribe", "--", input, `--out=${P.transcript}`, "--language=ja", "--force"], { cwd: REMOTION, shell: process.platform === "win32", stdio: ["ignore", "ignore", "inherit"] });
  // 声のかたまりごとの文字起こし（2026-12-11 字幕のずれ対策）：文全体の文字起こしは時刻が 0.4〜0.9 秒早く付くことがあったので、
  // 声の間（0.15 秒以上、0.15 秒未満の音は息としてつなぐ）で区切ったかたまりを1つずつ文字起こしし、かたまりの始まり・終わりを正確な時刻にする
  const cut = readJson(P.cut);
  /** @type {number[][]} */
  const pz = [];
  for (const [a, b] of cut.pauses ?? []) {
    const l = pz.at(-1);
    if (l && a - l[1] < 0.15) l[1] = b;
    else pz.push([a, b]);
  }
  const gaps = pz.filter(([a, b]) => b - a >= 0.15);
  /** @type {number[][]} */
  const spans = [];
  let t0 = 0;
  for (const [a, b] of gaps) {
    if (a - t0 >= 0.15) spans.push([t0, a]);
    t0 = b;
  }
  if (cut.seconds - t0 >= 0.15) spans.push([t0, cut.seconds]);
  const tmpWav = path.join(dir, "intermediate", "run.wav"), tmpJson = path.join(dir, "intermediate", "run.json");
  /** @type {{ start: number, end: number, text: string }[]} */
  const runs = [];
  for (const [a, b] of spans) {
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", String(Math.max(0, a - 0.05)), "-to", String(b + 0.05), "-i", input, "-ar", "16000", "-ac", "1", tmpWav]);
    let text = "";
    try {
      execFileSync(NPM, ["run", "-s", "video:transcribe", "--", tmpWav, `--out=${tmpJson}`, "--language=ja", "--force"], { cwd: REMOTION, shell: process.platform === "win32", stdio: ["ignore", "ignore", "ignore"] });
      text = readJson(tmpJson).text ?? "";
    } catch {}
    runs.push({ start: +a.toFixed(3), end: +b.toFixed(3), text });
  }
  for (const f of [tmpWav, tmpJson]) fs.rmSync(f, { force: true });
  writeJson(path.join(dir, "intermediate", "live-runs.json"), runs);
  console.log(`声のかたまり ${runs.length} 個を文字起こし → intermediate/live-runs.json`);
  readJson(P.transcript).segments.forEach((/** @type {any} */ s, /** @type {number} */ i) => console.log(`${String(i).padStart(2)} ${s.start.toFixed(2)}-${s.end.toFixed(2)} ${s.text}`));
  console.log(`次：${path.relative(ROOT, P.captions)} に文ごとの字幕を書く（上の文の数だけ。台本どおりの言葉）→ captions`);
} else if (cmd === "captions") {
  const band = opt("band") ?? "", credit = opt("credit"), bandImage = opt("band-image");
  if ((!band && !bandImage) || !credit) throw new Error('--band="1行目/2行目/3行目"（画面の下の黒い帯の要約）か --band-image=<画像>（下の部分に入れる画像）と、--credit="出典：…" が要ります');
  let bandImageRel = null;
  // 場面ごとに下の部分を切り替える（任意）：input/live-band.json = [{ "start": 秒, "end": 秒, "image": "<画像>" | "text": "172件", "fontSize": 200, "textColor": "#ffd400" }]
  //  秒は切った後の動画の時間（captions が出す字幕の時刻）。画像は assets/video/band-<n>.<ext> に写す。権利を確かめた画像・自分で作った図解だけ
//  映像は { "video": "<ファイル>", "from": 元の何秒目から, "text": 重ねる文字（任意） }（2026-12-11 ユーザー「犬とか猫の画像や映像も入れていいからね」）
  const itemsFile = path.join(ROOT, /** @type {string} */ (id), "input", "live-band.json");
  const items = fs.existsSync(itemsFile)
    ? JSON.parse(fs.readFileSync(itemsFile, "utf8")).map((/** @type {any} */ it, /** @type {number} */ n) => {
        if (it.video) {
          // 犬・猫などの映像（Pexels など利用条件のはっきりしたもの）：場面の長さだけ切り出し、1080 幅・音なしにして assets/video/band-<n>.mp4 へ
          const dst = path.join(path.dirname(P.source), `band-${n}.mp4`);
          execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", String(it.from ?? 0), "-i", path.resolve(path.dirname(itemsFile), it.video), "-t", String(it.end - it.start + 0.2), "-vf", "scale=1080:-2,fps=30", "-an", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", dst]);
          const { from, ...rest } = it;
          return { ...rest, video: `video/band-${n}.mp4` };
        }
        if (!it.image) return it;
        const ext = path.extname(it.image) || ".png";
        fs.copyFileSync(path.resolve(path.dirname(itemsFile), it.image), path.join(path.dirname(P.source), `band-${n}${ext}`));
        return { ...it, image: `video/band-${n}${ext}` };
      })
    : [];
  if (bandImage) {
    // 下の部分（1080×612）に入れる画像。assets/video/ に写して public から読む（権利を確かめた画像だけ：本人が作ったもの・出典を明記できる公式の画像など）
    const ext = path.extname(bandImage) || ".png";
    fs.copyFileSync(path.resolve(bandImage), path.join(path.dirname(P.source), `band${ext}`));
    bandImageRel = `video/band${ext}`;
  }
  const segs = readJson(P.transcript).segments;
  // 決まった表記（_shared/live-caption-words.json）に自動で直し、live-captions.json にも書き戻す（2026-12-31 ユーザー「何回も同じ漢字を指示するのめんどくさい」）
  const words = readJson(path.join(ROOT, "_shared", "live-caption-words.json")).words.map((/** @type {any} */ w) => ({ re: new RegExp(w.from, "g"), to: w.to }));
  const fixWords = (/** @type {string} */ t) => words.reduce((/** @type {string} */ a, /** @type {any} */ w) => a.replace(w.re, w.to), t);
  const rawChunks = readJson(P.captions);
  const chunks = Array.isArray(rawChunks) ? rawChunks.map((/** @type {string[]} */ cs) => cs.map(fixWords)) : rawChunks;
  if (JSON.stringify(chunks) !== JSON.stringify(rawChunks)) {
    writeJson(P.captions, chunks);
    console.log("決まった表記に直しました（_shared/live-caption-words.json）");
  }
  if (!Array.isArray(chunks) || chunks.length !== segs.length) throw new Error(`live-captions.json の文の数 ${chunks?.length} が文字起こしの ${segs.length} と違います（transcribe の表示に合わせる）`);
  const dur = duration(P.source);
  const norm = (/** @type {string} */ s) => s.replace(/[\s、。？！?!,，]/g, "");
  // 字幕の切り替え：文の区間の中で、話す長さ（数字は重め）で割り振る。文字起こしの単語の時刻と大きくずれなければ平均する
  const wt = (/** @type {string} */ c) => [...norm(c)].reduce((a, ch) => a + (/[0-9]/.test(ch) ? 1.6 : /[A-Za-z.]/.test(ch) ? 0.8 : 1), 0);
  /** @type {{ start: number, end: number, text: string }[]} */
  const lines = [];
  // 字幕の切り替えを声に合わせる（2026-12-11 ユーザー「字幕声とずれてる」）：文字起こしの1文字ごとの時刻と、字幕の文字を
  // 最長共通部分列で対応させ、各字幕の最初の文字を話し始めた時刻で出す（対応しない文字は前後の対応から割り振る）。
  // 文字の違い（検疫→検挙・一→1・5,494→5494）があっても、周りの文字で位置が決まる
  const nz = (/** @type {string} */ t) =>
    t
      .normalize("NFKC")
      .replace(/[\s、。，,．.！!？?・「」『』（）()〜~ー―\-：:]/g, "")
      .toLowerCase();
  const pausesAll = /** @type {number[][]} */ ((fs.existsSync(P.cut) ? readJson(P.cut) : {}).pauses ?? []);
  const runsFile = path.join(dir, "intermediate", "live-runs.json");
  if (fs.existsSync(runsFile)) {
    // 声のかたまりの文字起こし（正確な始まり・終わり）に、字幕の文字を最長共通部分列で対応させる（動画全体で1回）
    const runs = readJson(runsFile);
    /** @type {{ c: string, t: number, first: boolean }[]} */
    const src = [];
    for (const r of runs) {
      // かたまりの中は読む長さで割り振る：数字は1文字が長い（「89120」＝はちまんきゅうせんひゃくにじゅう）ので 2.4 文字分
      const t = nz(fixWords(r.text));
      const w = [...t].map((ch) => (/[0-9]/.test(ch) ? 2.4 : 1));
      const total = w.reduce((a, b) => a + b, 0) || 1;
      let acc = 0;
      for (let k = 0; k < t.length; k++) {
        src.push({ c: t[k], t: r.start + ((r.end - r.start) * acc) / total, first: k === 0 });
        acc += w[k];
      }
    }
    const flat = chunks.flat();
    const tgt = flat.map((/** @type {string} */ c) => nz(c));
    const T = tgt.join("");
    const n = T.length, m = src.length;
    const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) dp[x][y] = T[x] === src[y].c ? dp[x + 1][y + 1] + 1 : Math.max(dp[x + 1][y], dp[x][y + 1]);
    /** @type {(number|null)[]} */
    const map = new Array(n).fill(null);
    for (let x = 0, y = 0; x < n && y < m; ) {
      if (T[x] === src[y].c) (map[x] = y), x++, y++;
      else if (dp[x + 1][y] >= dp[x][y + 1]) x++;
      else y++;
    }
    // 字幕の最初の文字の時刻：対応する文字の時刻。対応がなければ、前後の対応から文字数で割り振る
    const timeAt = (/** @type {number} */ x) => {
      if (map[x] != null) return src[/** @type {number} */ (map[x])].t;
      let a = x - 1, b = x + 1;
      while (a >= 0 && map[a] == null) a--;
      while (b < n && map[b] == null) b++;
      const ta = a >= 0 ? src[/** @type {number} */ (map[a])].t : runs[0]?.start ?? 0, tb = b < n ? src[/** @type {number} */ (map[b])].t : runs.at(-1)?.end ?? dur;
      return ta + ((tb - ta) * (x - (a >= 0 ? a : -1))) / ((b < n ? b : n) - (a >= 0 ? a : -1));
    };
    // 字幕の出だしが、かたまりの最初の数文字なら、かたまりの始まりに合わせる（間の直後に切り替える）
    const startOf = (/** @type {number} */ x) => {
      const y = map[x];
      if (y != null) {
        let k = y;
        while (k > 0 && !src[k].first && y - k < 3) k--;
        if (src[k].first) return runs.find((/** @type {any} */ r) => Math.abs(r.start - src[k].t) < 1e-6)?.start ?? src[y].t;
      }
      return timeAt(x);
    };
    let off = 0;
    const starts = flat.map((/** @type {string} */ _c, /** @type {number} */ k) => {
      const v = startOf(off);
      off += tgt[k].length;
      return v;
    });
    const lastEnd = (runs.at(-1)?.end ?? dur) + 0.3;
    flat.forEach((/** @type {string} */ c, /** @type {number} */ k) => {
      const st = Math.max(0, k === 0 ? Math.min(starts[0], 0) : starts[k] - 0.05);
      const en = k === flat.length - 1 ? lastEnd : starts[k + 1] - 0.05;
      lines.push({ start: +st.toFixed(2), end: +Math.max(en, st + 0.3).toFixed(2), text: c });
    });
  } else segs.forEach((/** @type {any} */ seg, /** @type {number} */ i) => {
    /** @type {{ c: string, t: number }[]} */
    const src = [];
    for (const w of (seg.words ?? []).filter((/** @type {any} */ w) => typeof w.start === "number")) {
      const t = nz(w.word ?? w.text ?? "");
      for (let k = 0; k < t.length; k++) src.push({ c: t[k], t: w.start + ((w.end - w.start) * k) / t.length });
    }
    const cs = chunks[i];
    const tgt = cs.map((/** @type {string} */ c) => nz(c));
    const T = tgt.join("");
    // LCS
    const n = T.length, m = src.length;
    const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) dp[x][y] = T[x] === src[y].c ? dp[x + 1][y + 1] + 1 : Math.max(dp[x + 1][y], dp[x][y + 1]);
    /** @type {(number|null)[]} */
    const map = new Array(n).fill(null);
    for (let x = 0, y = 0; x < n && y < m; ) {
      if (T[x] === src[y].c) (map[x] = src[y].t), x++, y++;
      else if (dp[x + 1][y] >= dp[x][y + 1]) x++;
      else y++;
    }
    // 対応しない文字は前後の対応の間を文字数で割り振る（端は文の始め・終わり）
    const timeOf = (/** @type {number} */ x) => {
      if (map[x] != null) return /** @type {number} */ (map[x]);
      let a = x - 1, b = x + 1;
      while (a >= 0 && map[a] == null) a--;
      while (b < n && map[b] == null) b++;
      const ta = a >= 0 ? /** @type {number} */ (map[a]) : seg.start, tb = b < n ? /** @type {number} */ (map[b]) : seg.end;
      const xa = a >= 0 ? a : -1, xb = b < n ? b : n;
      return ta + ((tb - ta) * (x - xa)) / (xb - xa);
    };
    // 声の間で切り替える（2026-12-11 ユーザー「字幕声とずれてる」）：文の中の声の間（0.1 秒以上・間に挟まる 0.15 秒未満の音は息やノイズとしてつなぐ）の終わりを候補に、
    // 字幕の文字の割合（数字は 1.6 文字分）と、声が出ている時間の割合がいちばん合う組み合わせを選ぶ。合う間がない切れ目は文字起こしの時刻
    /** @type {(number|null)[]} */
    const snap = new Array(cs.length).fill(null);
    {
      /** @type {number[][]} */
      const pz = [];
      for (const [a, b] of pausesAll) {
        if (b <= seg.start - 0.3 || a >= seg.end) continue;
        const l = pz.at(-1);
        if (l && a - l[1] < 0.15) l[1] = b;
        else pz.push([a, b]);
      }
      const ps = pz.filter(([a, b]) => b - a >= 0.1);
      const sp0 = Math.max(seg.start, ps.find(([a, b]) => a <= seg.start + 0.05 && b > seg.start)?.[1] ?? seg.start);
      const voiced = (/** @type {number} */ t) => {
        let v = t - sp0;
        for (const [a, b] of ps) v -= Math.max(0, Math.min(b, t) - Math.max(a, sp0));
        return Math.max(0, v);
      };
      const segEnd = Math.min(seg.end + 0.3, ps.find(([a]) => a >= seg.end - 0.3)?.[0] ?? seg.end);
      const V = voiced(segEnd) || 1;
      const cand = ps.map(([, b]) => b).filter((b) => b > sp0 + 0.2 && b < segEnd - 0.2);
      const W = cs.reduce((/** @type {number} */ x, /** @type {string} */ c) => x + wt(c), 0) || 1;
      const F = [];
      for (let k = 1, acc = 0; k < cs.length; k++) (acc += wt(cs[k - 1])), F.push(acc / W);
      const fc = cand.map((c) => voiced(c) / V);
      const NONE = 0.02;
      // dp[j][q]：j 番目までの切れ目を決め、最後に使った候補が q（-1 は始め）のときの最小のずれ
      const K = F.length, Q = cand.length;
      /** @type {number[][]} */
      const dp = Array.from({ length: K + 1 }, () => new Array(Q + 1).fill(Infinity));
      /** @type {number[][][]} */
      const from = Array.from({ length: K + 1 }, () => Array.from({ length: Q + 1 }, () => [-1, -1, -1]));
      dp[0][0] = 0;
      for (let j = 0; j < K; j++)
        for (let q = 0; q <= Q; q++) {
          if (dp[j][q] === Infinity) continue;
          // 候補を使わない
          if (dp[j][q] + NONE < dp[j + 1][q]) (dp[j + 1][q] = dp[j][q] + NONE), (from[j + 1][q] = [q, -1, j]);
          // 候補 r（前に使った q より後）を使う
          for (let r = q; r < Q; r++) {
            const cost = dp[j][q] + (fc[r] - F[j]) ** 2;
            if (cost < dp[j + 1][r + 1]) (dp[j + 1][r + 1] = cost), (from[j + 1][r + 1] = [q, r, j]);
          }
        }
      let q = 0;
      for (let x = 1; x <= Q; x++) if (dp[K][x] < dp[K][q]) q = x;
      for (let j = K; j > 0; j--) {
        const [pq, r] = from[j][q];
        if (r >= 0) snap[j] = cand[r];
        q = pq;
      }
    }
    let off = 0;
    cs.forEach((/** @type {string} */ c, /** @type {number} */ k) => {
      // 文字起こしの時刻が文の頭でまとめて早く付くことがある（「皆さんはこの罰重い」が同じ時刻）ので、文字数で割った時刻と 0.6 秒以上違えば文字数の方
      const lin = seg.start + ((seg.end - seg.start) * off) / Math.max(1, n);
      const est = timeOf(off) - 0.05;
      const start = k === 0 ? Math.min(seg.start, timeOf(0)) : snap[k] != null ? /** @type {number} */ (snap[k]) - 0.05 : Math.abs(est - lin) > 0.6 ? lin : est;
      off += tgt[k].length;
      const end = k === cs.length - 1 ? seg.end + 0.25 : snap[k + 1] != null ? /** @type {number} */ (snap[k + 1]) - 0.05 : timeOf(off) - 0.05;
      lines.push({ start: +Math.max(0, start).toFixed(2), end: +end.toFixed(2), text: c });
    });
  });
  for (let k = 0; k < lines.length - 1; k++) {
    if (lines[k].end > lines[k + 1].start) lines[k].end = lines[k + 1].start;
    if (lines[k + 1].start - lines[k].end < 0.35) lines[k].end = lines[k + 1].start;
  }
  if (lines.length) lines[lines.length - 1].end = +Math.min(dur, Math.max(lines[lines.length - 1].end, dur - 0.1)).toFixed(2);
  const old = fs.existsSync(P.script) ? readJson(P.script) : {};
  const cut = fs.existsSync(P.cut) ? readJson(P.cut) : {};
  const script = {
    id,
    template: "x-clip-narration",
    live: true,
    source: { file: cut.source ?? old.source?.file ?? null, note: "本人の撮影（Google ドライブ ゆたてぃ_撮影）" },
    clip: { file: "source.mp4", start: 0, end: +dur.toFixed(3), width: 1080, height: 1920 },
    layout: { fit: "cover", videoOffsetY: Number(opt("video-up") ?? 370), captionY: Number(opt("caption-y") ?? 960), lineMaxFont: 100, lineColor: "#ffffff", lineStroke: "#cc2c20", band: { ...(band ? { text: band.split("/").join("\n") } : {}), ...(bandImageRel ? { image: bandImageRel } : {}), ...(items.length ? { items } : {}), top: 1308, fontSize: 84 } },
    mix: { sourceGainDb: 0 },
    voice: { speaker: 3, name: "なし（本人の声だけ）", speedScale: 1 },
    pronunciation: {},
    // 帯の要約がタイトルの役（timeline に title のカードは置かない）。sentences は台本の形の確認用に1つだけ
    sentences: [{ at: 0, style: "title", cards: [{ text: band.split("/").join(""), caption: band.split("/").join("\n") }] }],
    lines,
    credit,
  };
  writeJson(P.script, script);
  writeJson(P.timeline, { duration: dur, cards: [] });
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", String(dur), "-c:a", "pcm_s16le", P.narration]);
  for (const l of lines) console.log(`${l.start.toFixed(2)}-${l.end.toFixed(2)}${l.end - l.start < 0.8 ? " ※短い" : ""} ${l.text.replace(/\n/g, "／")}`);
  console.log(`書きました：input/script.json（字幕 ${lines.length} 枚）・audio/timeline.json・audio/narration.wav（無音 ${dur.toFixed(1)} 秒）→ production.mjs validate → sm.mjs render / encode → quality-check`);
} else {
  console.log(`知らないコマンド：${cmd}`);
  process.exit(1);
}
