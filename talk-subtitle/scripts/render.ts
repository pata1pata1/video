// Phase 3 final: intermediate/cut.mp4 + the approved subtitles (burned in, input/subtitle-style.json)
// + loudness normalised to -14 LUFS (true peak ≤ -1.5 dBTP) → output/final.mp4, then verified.
//   npm run render -- --project=<id> [--force] [--check-only]（--check-only：書き出し済みの final.partial.mp4 を検証だけし直す）
// Written to output/final.partial.mp4 first and renamed only when every check passes.
// Report: output/final.report.json.

import fs from "node:fs";
import path from "node:path";
import { approvedBurnCues, burnWhole, loudnormFilter, prepareRenderAudio } from "../src/burn.ts";
import { bandFilter } from "../remotion/presetMath.ts";
import { fmtTime, parseArgs, runCli, UserError } from "../src/cli.ts";
import { audioLagMs, decodedFrameTimestamps, frameTimestamps, grayFrame, monoFloat, outToSrc, readWav16, type Timemap } from "../src/cut.ts";
import { probeMedia, runTool } from "../src/engine.ts";
import { assertSourceUnchanged, assertWritable, loadProject, sha256File, writeJsonAtomic } from "../src/project.ts";
import { checkCutInputs } from "../src/subtitles.ts";
import { loadSettings, mosaicFilter } from "../src/config.ts";

const TARGET_LUFS = -14;
const TARGET_TP = -1.5;
/** The final check: true peak at or under this. */
const TP_LIMIT = -1.0;

await runCli(async () => {
  const args = parseArgs();
  const project = loadProject(args.get("project"));
  const { paths, json } = project;
  assertWritable(project);
  const final = path.join(paths.output, "final.mp4");
  const partial = path.join(paths.output, "final.partial.mp4");
  const reportFile = path.join(paths.output, "final.report.json");
  if (fs.existsSync(final) && !args.has("force")) throw new UserError(`${path.relative(paths.root, final)} は既にあります（作り直すなら --force）。`);

  // Inputs: source unchanged, cut.mp4 made from the current approvals, subtitles approved.
  const sourceFile = assertSourceUnchanged(project);
  const sourceSha256 = json.source!.sha256;
  if ((await sha256File(sourceFile)) !== sourceSha256) throw new UserError("元動画の sha256 が登録時と違います。");
  const { timemap, report: cutReport } = checkCutInputs(paths, sourceSha256);
  const plan = await approvedBurnCues(paths, json.id);
  console.log(`字幕 ${plan.cues.length} 件（1行 ${plan.cues.filter((c) => c.lines.length === 1).length}・2行 ${plan.cues.filter((c) => c.lines.length === 2).length}）、preset ${plan.preset.name}、${plan.width}×${plan.height}`);
  if (plan.cues.some((c) => c.lines.length > 2)) throw new UserError("3行以上の字幕があります。");

  // Loudness: measure, then one linear gain (loudnorm with the measured values).
  // BGM (input/bgm/): mixed under the voice first, then the mix is normalised as one.
  const mix = await prepareRenderAudio(paths, plan.duration, { targetLufs: TARGET_LUFS, truePeakDb: TARGET_TP });
  if (mix.bgm) console.log(`BGM: ${mix.bgm}（声より ${mix.belowVoiceDb} LU 下、ゲイン ${mix.gainDb}dB、声の間は大きく・話す間は小さく）`);
  console.log(`声を ${mix.limit.gainDb}dB 上げ、ピークを ${mix.limit.limitDb}dB で抑えました（大きい瞬間だけ）`);
  console.log("音量を測定中…");
  const { before, filter: audioFilter } = await loudnormFilter(mix.file, TARGET_LUFS, TARGET_TP);
  console.log(`  ${mix.bgm ? "声＋BGM" : "声"}（ピークを抑えた後）: ${before.integratedLufs} LUFS、true peak ${before.truePeakDb} dBTP、LRA ${before.loudnessRangeLu} LU`);

  // --check-only: check an existing output/final.partial.mp4 again (after a fix to the checks), without burning.
  const checkOnly = args.has("check-only");
  if (checkOnly && !fs.existsSync(partial)) throw new UserError("--check-only: output/final.partial.mp4 がありません。");
  if (checkOnly) {
    console.log("書き出し済みの output/final.partial.mp4 を検証します（書き出しはしません）");
    fs.rmSync(path.dirname(mix.file), { recursive: true, force: true });
  } else {
    console.log("全編を書き出し中（字幕の画像を作ってから H.264 で書き出し。数分かかります）…");
    const t0 = Date.now();
    fs.rmSync(partial, { force: true });
    const { parts } = await burnWhole(paths, plan, partial, { audioFilter, audioInput: mix.file, timeoutMs: 3 * 60 * 60 * 1000, log: (s) => console.log(s), // A long video in parts: the shared engine's encoder lowers the peak until the AAC is under the check's
      // limit; with -1.5 here it overshot to -2.1 dBTP and -14.6 LUFS (live-talk).
      loudness: { targetLufs: TARGET_LUFS, truePeakDb: TP_LIMIT } });
    if (parts > 1) console.log(`  ${parts} 区間に分けて焼き込み、つなぎました`);
    fs.rmSync(path.dirname(mix.file), { recursive: true, force: true });
    console.log(`  書き出し ${((Date.now() - t0) / 1000).toFixed(0)}秒`);
  }

  // ---- checks ----
  console.log("検証中…");
  const problems: string[] = [];
  const info = await probeMedia(partial);
  const { stdout: streamsOut } = await runTool("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,duration,sample_rate,channels,start_time:stream_side_data=rotation", "-of", "json", partial]);
  const streams = (JSON.parse(streamsOut) as { streams: Record<string, unknown>[] }).streams;
  const v = streams.find((s) => s.codec_type === "video")!;
  const a = streams.find((s) => s.codec_type === "audio");
  if (!a) problems.push("音声がない");
  const width = Number(v.width);
  const height = Number(v.height);
  // Same size as cut.mp4 (the subtitles are drawn for it); not always 1920×1080 (live-talk is 720×406).
  if (width !== plan.width || height !== plan.height) problems.push(`解像度が ${width}×${height}（cut.mp4 は ${plan.width}×${plan.height}）`);
  const rotation = Number((v.side_data_list as { rotation?: number }[] | undefined)?.find((d) => d.rotation !== undefined)?.rotation ?? 0);
  if (rotation !== 0) problems.push(`回転情報が付いている（${rotation}°）`);

  const times = await frameTimestamps(partial);
  // Compared with the frames cut.mp4 really decodes to (its packet count can be one more, see decodedFrameTimestamps).
  const cutTimes = await decodedFrameTimestamps(paths.cutFinal);
  const cutFrames = cutTimes.length;
  if (cutFrames !== cutReport.actual.frames) console.log(`  cut.mp4: パケット ${cutReport.actual.frames}・取り出せるフレーム ${cutFrames}（フレームの数で比べます）`);
  if (times.length !== cutFrames) problems.push(`フレーム数が cut.mp4 と違う（${times.length}／${cutFrames}）`);
  // Every frame keeps its cut.mp4 time (no duplicated or shifted timestamps).
  const maxFrameShiftMs = Math.round(Math.max(0, ...times.map((t, i) => Math.abs(t - (cutTimes[i] ?? Infinity)))) * 1e5) / 100;
  const dupTimes = times.filter((t, i) => i > 0 && t <= times[i - 1] + 1e-6).length;
  if (dupTimes) problems.push(`同じ時刻のフレームが ${dupTimes} 組ある`);
  if (!(maxFrameShiftMs <= 0.1)) problems.push(`フレームの時刻が cut.mp4 と最大 ${maxFrameShiftMs}ms 違う`);
  const lastGap = times.length > 1 ? times[times.length - 1] - times[times.length - 2] : 0;
  const videoSeconds = times.length ? times[times.length - 1] + lastGap : 0;
  const audioSeconds = Number(a?.duration ?? 0);
  const cutGap = cutTimes.length > 1 ? cutTimes[cutTimes.length - 1] - cutTimes[cutTimes.length - 2] : 0;
  const cutVideoSeconds = cutTimes.length ? cutTimes[cutTimes.length - 1] + cutGap : 0;
  if (Math.abs(videoSeconds - cutVideoSeconds) > 0.02) problems.push(`映像の長さが cut.mp4 と ${(videoSeconds - cutVideoSeconds).toFixed(3)}秒違う`);
  // AAC is written in 1024-sample frames (21.3 ms at 48 kHz), so the re-encoded length rounds up by up to
  // about two frames (63.670 s → 63.700 s seen on 2026-11-04; the old 0.03 s limit failed on that by chance).
  const AAC_SLACK_SECONDS = (2 * 1024) / 48000 + 0.001;
  if (Math.abs(audioSeconds - cutReport.actual.audioSeconds) > AAC_SLACK_SECONDS) problems.push(`音声の長さが cut.mp4 と ${(audioSeconds - cutReport.actual.audioSeconds).toFixed(3)}秒違う`);
  const startDiff = Math.abs(Number(v.start_time ?? 0) - Number(a?.start_time ?? 0));
  if (startDiff > 0.005) problems.push(`映像と音声の開始時刻が ${(startDiff * 1000).toFixed(1)}ms 違う`);

  // Loudness of the result (ebur128, true peak).
  const { stderr: ebur } = await runTool("ffmpeg", ["-hide_banner", "-nostdin", "-i", partial, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"], { timeoutMs: 30 * 60 * 1000 });
  const summary = ebur.slice(ebur.lastIndexOf("Summary:"));
  const integrated = Number(summary.match(/I:\s*(-?[\d.]+) LUFS/)?.[1]);
  const truePeak = Number(summary.match(/Peak:\s*(-?[\d.]+|-inf) dBFS/)?.[1]);
  const lraOut = Number(summary.match(/LRA:\s*(-?[\d.]+) LU/)?.[1]);
  if (!(Math.abs(integrated - TARGET_LUFS) <= 0.5)) problems.push(`ラウドネスが ${integrated} LUFS（目標 ${TARGET_LUFS}）`);
  if (!(truePeak <= TP_LIMIT)) problems.push(`true peak が ${truePeak} dBTP（${TP_LIMIT} を超える）`);

  // Sync: final audio against the source audio through the timemap (end to end), and frames against cut.mp4.
  const work = fs.mkdtempSync(path.join(paths.intermediate, "render-verify-"));
  const audioChecks: { outT: number; srcT: number; lagMs: number; corr: number }[] = [];
  const videoChecks: { outT: number; mad: number; madNeighbours: number[] }[] = [];
  const subtitleChecks: { id: string; t: number; diff: number }[] = []; // diff: changed pixels in the subtitle band
  try {
    const decoded = path.join(work, "final-16k.wav");
    await runTool("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", partial, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", decoded]);
    const out = monoFloat(readWav16(decoded));
    const src = monoFloat(readWav16(paths.audioWav));
    const segs = (timemap as Timemap).segments.filter((s) => s.outEnd - s.outStart >= 2);
    const picks = Array.from(new Set(Array.from({ length: Math.min(10, segs.length) }, (_, i) => segs[Math.floor((i * (segs.length - 1)) / Math.max(1, Math.min(10, segs.length) - 1))])));
    for (const s of picks) {
      const outT = s.outStart + (s.outEnd - s.outStart) / 2 - 0.5;
      const srcT = outToSrc(timemap as Timemap, outT);
      const r = audioLagMs(src, out, srcT, outT, 16000);
      audioChecks.push({ outT: Math.round(outT * 1000) / 1000, srcT: Math.round(srcT * 1000) / 1000, ...r });
      if (Math.abs(r.lagMs) > 10 || r.corr < 0.8) problems.push(`音声の位置がずれている可能性（${fmtTime(outT)}: ${r.lagMs}ms、相関 ${r.corr}）`);
    }
    // cut.mp4 frames get the render's brightness first, so they are compared like with like.
    const bright = loadSettings(paths).render.brightness;
    // The same mosaics too (settings.json render.mosaic), so only the subtitles differ.
    const refFilter = [bright === 1 ? null : `lutyuv=y='clip(16+(val-16)*${bright},16,235)'`, mosaicFilter(loadSettings(paths).render.mosaic)].filter(Boolean).join(",") || undefined;
    // Frames: the final frame should match cut.mp4 at the same time better than ±6 frames (upper part, above the subtitles).
    const top = (f: Float64Array) => f.subarray(0, 64 * 22);
    const madTop = (x: Float64Array, y: Float64Array) => {
      const p = top(x), q = top(y);
      let s = 0;
      for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]);
      return Math.round((s / p.length) * 100) / 100;
    };
    for (const s of picks.slice(0, 6)) {
      const k = times.findIndex((t) => t >= s.outStart + (s.outEnd - s.outStart) / 2);
      const t = times[k];
      const o = await grayFrame(partial, t + 0.002, work);
      const here = madTop(o, await grayFrame(paths.cutFinal, t + 0.002, work, refFilter));
      const nb: number[] = [];
      for (const d of [-6, 6]) nb.push(madTop(o, await grayFrame(paths.cutFinal, times[k + d] + 0.002, work, refFilter)));
      videoChecks.push({ outT: Math.round(t * 1000) / 1000, mad: here, madNeighbours: nb });
      if (!(here < Math.min(...nb)) && here > 0.5) problems.push(`映像の位置がずれている可能性（${fmtTime(t)}）`);
    }
    // Every subtitle is on screen: in the middle of each cue, the subtitle band (bottom 40% at
    // 480×108) has clearly changed pixels against cut.mp4 — even a one-character 「ね」 gives dozens.
    const band = async (file: string, t: number, pre?: string) => {
      const raw = path.join(work, "band.gray");
      await runTool("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-ss", t.toFixed(4), "-i", file, "-frames:v", "1",
        "-vf", `${pre ? `${pre},` : ""}crop=iw:ih*0.4:0:ih*0.6,scale=480:108,format=gray`, "-f", "rawvideo", raw]);
      return fs.readFileSync(raw);
    };
    // With a band (subtitle-style.json band) the reference gets the same band, so only the subtitle differs.
    const bandRef = bandFilter(plan.preset, plan.width, plan.height);
    const subRefFilter = [refFilter, bandRef].filter(Boolean).join(",") || undefined;
    for (const c of plan.cues) {
      const t = (c.start + c.end) / 2;
      const x = await band(partial, t);
      const y = await band(paths.cutFinal, t, subRefFilter);
      let changed = 0;
      for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 48) changed++;
      subtitleChecks.push({ id: c.id, t: Math.round(t * 1000) / 1000, diff: changed });
    }
    const missing = subtitleChecks.filter((c) => c.diff < 20);
    if (missing.length) problems.push(`字幕が見えない可能性: ${missing.map((m) => m.id).join(", ")}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }

  // Integrity: decode every frame and sample; any error fails. (passthrough + the file's own time
  // base, so the null muxer does not round cut.mp4's uneven frame times to 1/60 s and complain.)
  const { stderr: decodeErr } = await runTool("ffmpeg", ["-hide_banner", "-v", "error", "-nostdin", "-i", partial, "-fps_mode", "passthrough", "-enc_time_base:v", "demux", "-f", "null", "-"], { timeoutMs: 60 * 60 * 1000, check: false });
  if (decodeErr.trim()) problems.push(`デコード時のエラー: ${decodeErr.trim().split("\n").slice(0, 3).join(" / ")}`);
  if ((await sha256File(sourceFile)) !== sourceSha256) problems.push("元動画の sha256 が変わった");

  const fpsOf = (r: unknown) => {
    const [n, d] = String(r).split("/").map(Number);
    return d ? n / d : NaN;
  };
  const report = {
    createdAt: new Date().toISOString(),
    output: "final.mp4",
    ok: problems.length === 0,
    problems,
    inputs: { cut: "intermediate/cut.mp4", cutFrames, bgm: mix.bgm ? { file: `input/bgm/${mix.bgm}`, belowVoiceDb: mix.belowVoiceDb, gainDb: mix.gainDb } : null, peakLimit: mix.limit, brightness: loadSettings(paths).render.brightness, subtitlesApproved: true, preset: plan.preset.name, sourceSha256 },
    file: { bytes: fs.statSync(partial).size, sha256: await sha256File(partial), formatSeconds: info.durationSeconds },
    video: { codec: v.codec_name, width, height, rotation, rFrameRate: v.r_frame_rate, avgFps: Math.round(fpsOf(v.avg_frame_rate) * 1000) / 1000, frames: times.length, seconds: Math.round(videoSeconds * 1e6) / 1e6 },
    audio: { codec: a?.codec_name, sampleRate: Number(a?.sample_rate), channels: Number(a?.channels), seconds: audioSeconds },
    loudness: {
      before: { integratedLufs: before.integratedLufs, truePeakDb: before.truePeakDb, lraLu: before.loudnessRangeLu },
      target: { integratedLufs: TARGET_LUFS, truePeakDb: TARGET_TP },
      after: { integratedLufs: integrated, truePeakDb: truePeak, lraLu: lraOut },
    },
    subtitles: { count: plan.cues.length, oneLine: plan.cues.filter((c) => c.lines.length === 1).length, twoLines: plan.cues.filter((c) => c.lines.length === 2).length, checks: subtitleChecks },
    sync: { startDiffMs: Math.round(startDiff * 10000) / 10, maxFrameShiftMs, duplicateFrameTimes: dupTimes, audioChecks, videoChecks },
  };
  writeJsonAtomic(reportFile, report);
  if (problems.length) {
    console.log(`！ 問題があるため final.mp4 にはしていません（${path.relative(paths.root, partial)} を残しています）:`);
    for (const p of problems) console.log(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  fs.renameSync(partial, final);
  console.log(`→ ${path.relative(paths.root, final)}（${(report.file.bytes / 1e6).toFixed(1)} MB、${fmtTime(videoSeconds)}、${width}×${height}、${report.video.rFrameRate}）`);
  console.log(`  ラウドネス ${integrated} LUFS／true peak ${truePeak} dBTP／字幕 ${plan.cues.length} 件／音声のずれ 最大 ${Math.max(...audioChecks.map((c) => Math.abs(c.lagMs)))}ms`);
  console.log(`  検証結果: ${path.relative(paths.root, reportFile)}`);
});
