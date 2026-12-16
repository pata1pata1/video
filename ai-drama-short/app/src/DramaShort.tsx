// ai-drama-short の描画（縦型 9:16・1080x1920）。カットの時刻・台詞・モーラは audio/timeline.json（ads.mjs voices が実際の音声から作る）。
// clip のあるカットはその縦型映像（生成・提供。1080x1920 に拡大済み。音は使わない）を、無いカットは縦型の絵コンテ（仮素材）を描く。
// 字幕・テロップ・話数は timeline.safeArea（選んだ SNS の UI と重ならない範囲。_shared/safe-areas.json）の内側にだけ置く。
import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, interpolate, random, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Bust, type Character, type Expression } from "./Character";

type LineTiming = { startSec: number; seconds: number; moras: [number, number][]; color: string; speaker: string; character: string | null };
type Props = Record<string, unknown>;
type PhoneData = { label?: string; text?: string; endedText?: string; title?: string; caller?: string; number?: string; time?: string; header?: string; footer?: string };
export type SafeArea = { top: number; bottom: number; left: number; right: number; from?: string };
export type Shot = {
  id: string; scene?: string; visual: string; character?: string; card?: string; transition?: string; role?: string; framing?: string;
  expression?: Expression; intensity?: string; lookAtPhone?: boolean; phone?: PhoneData; props?: Props;
  speaker?: string; text?: string; startFrame: number; durationFrames: number; lineTiming?: LineTiming;
  clip?: { src: string; playbackRate: number } | null;
};
export type Timeline = {
  version: number; fps: number; width: number; height: number; totalFrames: number; title: string; storyboardLabel: string;
  credits: string[]; characters: Record<string, Character>; shots: Shot[];
  safeArea?: SafeArea; platforms?: string[]; series?: { id: string; episode?: number } | null;
};

const SANS = '"Yu Gothic UI", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';
const SERIF = '"Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "Noto Serif JP", serif';
const DEFAULT_SAFE: SafeArea = { top: 269, bottom: 672, left: 65, right: 190 };
const str = (p: Props | undefined, k: string, d = "") => (typeof p?.[k] === "string" ? (p[k] as string) : d);

/** 0..1 how open the mouth is at absolute time t (seconds), from the line's mora timing. */
function mouthAt(t: number, lt?: LineTiming): number {
  if (!lt) return 0;
  const rel = t - lt.startSec;
  if (rel < 0 || rel > lt.seconds) return 0;
  for (const [s, e] of lt.moras) {
    if (rel >= s && rel <= e) return Math.sin(Math.PI * Math.min(1, ((rel - s) / Math.max(0.01, e - s)) * 1.15));
  }
  return 0;
}

const Rain: React.FC<{ count?: number; color?: string; seed?: string }> = ({ count = 70, color = "#9fc7ff", seed = "r" }) => {
  const frame = useCurrentFrame();
  return (
    <svg width="100%" height="100%" style={{ position: "absolute", inset: 0 }}>
      {Array.from({ length: count }, (_, i) => {
        const x = random(`${seed}x${i}`) * 1080;
        const speed = 30 + random(`${seed}s${i}`) * 24;
        const y = ((random(`${seed}y${i}`) * 2000 + frame * speed) % 2100) - 120;
        return <line key={i} x1={x} y1={y} x2={x - 6} y2={y + 42} stroke={color} strokeOpacity={0.22 + random(`${seed}o${i}`) * 0.3} strokeWidth={2} />;
      })}
    </svg>
  );
};

const LIGHT: Record<string, { bg: string; rim: string; rain: boolean }> = {
  night: { bg: "radial-gradient(circle at 60% 35%, #1b2b4a, #05070d 75%)", rim: "#5fb8ff", rain: true },
  dark: { bg: "radial-gradient(circle at 60% 35%, #0f1a2e, #020306 75%)", rim: "#5fb8ff", rain: true },
  dim: { bg: "radial-gradient(circle at 60% 35%, #262b38, #07080c 75%)", rim: "#b8c2d6", rain: false },
  morning: { bg: "linear-gradient(#a9c3d8, #e7eef3)", rim: "#fff3d6", rain: false },
};

/** テロップ（場所・時刻）。role "hook" のカットは大きく、安全領域の上端に置く。 */
const Card: React.FC<{ text: string; safe: SafeArea; hook: boolean }> = ({ text, safe, hook }) => {
  const frame = useCurrentFrame();
  const o = hook ? interpolate(frame, [0, 6], [0, 1], { extrapolateRight: "clamp" }) : interpolate(frame, [8, 20, 70, 85], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", left: safe.left, right: safe.right, top: safe.top + 24, display: "flex", justifyContent: "center", opacity: o }}>
      <div lang="ja" style={{ fontFamily: SANS, fontWeight: hook ? 800 : 500, fontSize: hook ? 64 : 44, lineHeight: 1.35, color: hook ? "#fff6d6" : "#e8eef8", letterSpacing: hook ? 3 : 5, textAlign: "center", textShadow: "0 2px 14px #000", background: "#05080fcc", padding: hook ? "18px 30px" : "10px 26px", borderRadius: 12, wordBreak: "auto-phrase" as React.CSSProperties["wordBreak"] }}>
        {text}
      </div>
    </div>
  );
};

/** 縦型のスマートフォン画面（画面いっぱいに大きく見せる）。 */
const PhoneScreen: React.FC<{ children: React.ReactNode; shake?: number; scale?: number }> = ({ children, shake = 0, scale = 1 }) => {
  const frame = useCurrentFrame();
  const dx = shake ? Math.sin(frame * 2.7) * shake : 0;
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 50%, #3a2a20 0%, #120c09 75%)", alignItems: "center", justifyContent: "center" }}>
      <div style={{ transform: `translateX(${dx}px) scale(${scale})`, width: 620, height: 1240, borderRadius: 72, background: "#0d0f14", border: "12px solid #23262e", boxShadow: "0 0 90px #4aa3ff44", position: "relative", overflow: "hidden", fontFamily: SANS, color: "#eef3fb" }}>
        {children}
      </div>
    </AbsoluteFill>
  );
};

const Waveform: React.FC<{ lt?: LineTiming; fps: number; strong?: boolean; label: string; safe: SafeArea }> = ({ lt, fps, strong, label, safe }) => {
  const frame = useCurrentFrame();
  const t = frame / fps;
  const speaking = lt ? t >= lt.startSec && t <= lt.startSec + lt.seconds : false;
  const m = lt ? Math.max(mouthAt(t, lt), speaking ? 0.14 : 0) : 0;
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 45%, #0d2540 0%, #03060c 70%)", alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", height: 700, marginTop: -200 }}>
        {Array.from({ length: 30 }, (_, i) => {
          const env = Math.sin((Math.PI * (i + 1)) / 31);
          const h = 10 + env * (m * (strong ? 600 : 440) * (0.55 + 0.45 * random(`w${i}-${Math.floor(frame / 2)}`)));
          return <div key={i} style={{ width: 16, height: h, borderRadius: 8, background: strong ? "#c5f0ff" : "#6fd0ff", boxShadow: `0 0 ${strong ? 30 : 16}px #4fc3ff` }} />;
        })}
      </div>
      {label && <div style={{ position: "absolute", top: safe.top + 140, left: safe.left, right: safe.right, textAlign: "center", fontFamily: SANS, fontSize: 36, color: "#8fb9d9", letterSpacing: 8 }}>{label}</div>}
    </AbsoluteFill>
  );
};

const Placeholder: React.FC<{ shot: Shot }> = ({ shot }) => (
  <AbsoluteFill style={{ background: "#141821", alignItems: "center", justifyContent: "center", fontFamily: SANS, color: "#9aa7ba", textAlign: "center", padding: 80 }}>
    <div style={{ fontSize: 44, letterSpacing: 4 }}>{shot.id}　{shot.visual}</div>
    <div style={{ fontSize: 30, marginTop: 24 }}>{str(shot.props, "text", "（この絵はまだ用意されていません）")}</div>
  </AbsoluteFill>
);

/** 人物の構図（縦型）：close-up＝顔を大きく画面上半分の中央、medium＝胸から上、wide＝全身が小さく背景が見える。 */
const FRAMING: Record<string, { left: number; top: number; width: number; height: number }> = {
  "close-up": { left: -110, top: 260, width: 1300, height: 1460 },
  medium: { left: 90, top: 520, width: 900, height: 1010 },
  wide: { left: 290, top: 820, width: 500, height: 560 },
};

const ShotView: React.FC<{ shot: Shot; tl: Timeline; safe: SafeArea }> = ({ shot, tl, safe }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tAbs = (shot.startFrame + frame) / fps;
  const mouth = mouthAt(tAbs, shot.lineTiming);
  const blink = frame % 97 < 3;
  const push = interpolate(frame, [0, shot.durationFrames], [1, 1.05]);
  const lt = shot.lineTiming ? { ...shot.lineTiming, startSec: shot.lineTiming.startSec - shot.startFrame / fps } : undefined;
  const ch = shot.character ? tl.characters[shot.character] : undefined;
  const p = shot.props;
  const phone = shot.phone ?? {};

  let body: React.ReactNode;
  if (shot.clip) {
    body = <OffthreadVideo src={staticFile(shot.clip.src)} muted playbackRate={shot.clip.playbackRate} style={{ width: "100%", height: "100%", objectFit: "cover" }} />;
  } else {
    switch (shot.visual) {
      case "character-close":
      case "room-wide": {
        const light = LIGHT[str(p, "light", shot.expression === "dark" ? "dark" : "night")] ?? LIGHT.night;
        const f = FRAMING[shot.framing ?? (shot.visual === "room-wide" ? "wide" : "close-up")] ?? FRAMING["close-up"];
        const phoneAtEar = (typeof p?.phoneAtEar === "boolean" ? (p.phoneAtEar as boolean) : shot.visual === "character-close") && !shot.lookAtPhone;
        body = (
          <AbsoluteFill style={{ background: light.bg }}>
            {light.rain && <Rain seed={`c${shot.id}`} count={40} color="#6d8fbf" />}
            {str(p, "clock") && <div style={{ position: "absolute", left: 0, right: 0, top: 560, textAlign: "center", fontFamily: "Consolas, monospace", fontSize: 72, color: "#ff5f5f", opacity: 0.8, letterSpacing: 6 }}>{str(p, "clock")}</div>}
            <div style={{ position: "absolute", ...f, filter: shot.expression === "dark" ? "brightness(0.55)" : undefined }}>
              <Bust look={ch?.look} expression={shot.expression ?? "neutral"} mouth={mouth} blink={blink} phoneAtEar={phoneAtEar} light={light.rim} idSuffix={shot.id} />
            </div>
            {shot.lookAtPhone && <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 100%, #6fb8ff55 0%, #00000000 55%)" }} />}
          </AbsoluteFill>
        );
        break;
      }
      case "two-shot": {
        // 2人を上下に置く（縦型で横並びは小さくなるため）。話している人を手前（下）に大きく。
        const light = LIGHT[str(p, "light", "night")] ?? LIGHT.night;
        const other = typeof p?.with === "string" ? tl.characters[p.with as string] : undefined;
        body = (
          <AbsoluteFill style={{ background: light.bg }}>
            <div style={{ position: "absolute", left: 340, top: 430, width: 560, height: 630, filter: "brightness(0.8)" }}>
              <Bust look={other?.look} expression="neutral" light={light.rim} idSuffix={`${shot.id}b`} />
            </div>
            <div style={{ position: "absolute", left: 40, top: 820, width: 820, height: 920 }}>
              <Bust look={ch?.look} expression={shot.expression ?? "neutral"} mouth={mouth} blink={blink} light={light.rim} idSuffix={`${shot.id}a`} />
            </div>
          </AbsoluteFill>
        );
        break;
      }
      case "phone-ring": {
        const pulse = 0.6 + 0.4 * Math.sin(frame / 3);
        body = (
          <PhoneScreen shake={frame > 6 ? 6 : 0}>
            <div style={{ position: "absolute", top: 230, width: "100%", textAlign: "center", fontSize: 40, color: "#9aa7ba" }}>{phone.label ?? "着信"}</div>
            <div style={{ position: "absolute", top: 320, width: "100%", textAlign: "center", fontSize: 84, fontWeight: 700 }}>{phone.text}</div>
            <div style={{ position: "absolute", bottom: 170, left: 100, width: 150, height: 150, borderRadius: "50%", background: "#d9453b" }} />
            <div style={{ position: "absolute", bottom: 170, right: 100, width: 150, height: 150, borderRadius: "50%", background: "#2fbf5b", opacity: pulse, boxShadow: `0 0 ${40 * pulse}px #2fbf5b` }} />
          </PhoneScreen>
        );
        break;
      }
      case "phone-message": {
        const text = phone.text ?? "";
        const chars = Math.floor(interpolate(frame, [fps * 0.4, fps * 1.5], [0, text.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
        body = (
          <PhoneScreen shake={frame > fps * 0.3 && frame < fps * 1.0 ? 4 : 0}>
            <div style={{ padding: "160px 40px" }}>
              <div style={{ fontSize: 36, color: "#9aa7ba", marginBottom: 34 }}>{phone.header ?? "メッセージ"}</div>
              <div lang="ja" style={{ background: "#2d6cdf", borderRadius: 32, padding: "32px 34px", fontSize: 50, lineHeight: 1.5, minHeight: 80, wordBreak: "auto-phrase" as React.CSSProperties["wordBreak"] }}>{text.slice(0, chars)}</div>
            </div>
          </PhoneScreen>
        );
        break;
      }
      case "phone-log": {
        const o = interpolate(frame, [fps * 0.6, fps * 1.1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        body = (
          <PhoneScreen scale={interpolate(frame, [0, shot.durationFrames], [1, 1.08])}>
            <div style={{ opacity: o, padding: "170px 44px" }}>
              <div style={{ fontSize: 38, color: "#9aa7ba", marginBottom: 36 }}>{phone.title ?? "通話履歴"}</div>
              <div style={{ background: "#1a1f2a", borderRadius: 22, padding: 34, border: "3px solid #d9453b" }}>
                <div style={{ fontSize: 30, color: "#9aa7ba" }}>発信者</div>
                <div style={{ fontSize: 58, fontWeight: 700, color: "#ff6b61" }}>{phone.caller}</div>
                {phone.number && <div style={{ fontSize: 36, marginTop: 12, color: "#ffd9d6", whiteSpace: "nowrap" }}>{phone.number}</div>}
                <div style={{ fontSize: 34, marginTop: 14, color: "#dfe7f3" }}>{phone.time}</div>
              </div>
              {phone.footer && <div style={{ marginTop: 30, fontSize: 30, color: "#6f7a8c" }}>{phone.footer}</div>}
            </div>
          </PhoneScreen>
        );
        break;
      }
      case "voice":
        body = <Waveform lt={lt} fps={fps} strong={shot.intensity === "strong"} label={str(p, "label")} safe={safe} />;
        break;
      case "prop-closeup":
        body = (
          <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 45%, #3a2a20, #0c0806 75%)", alignItems: "center", justifyContent: "center" }}>
            <svg viewBox="0 0 600 800" width="1000" height="1333" style={{ marginTop: -240 }}>
              <ellipse cx="300" cy="700" rx="250" ry="34" fill="#00000066" />
              <rect x="150" y="300" width="260" height="380" rx="26" fill="#f4f4f2" />
              <ellipse cx="280" cy="302" rx="130" ry="26" fill="#3b2416" />
              <path d="M410 380 C500 380 500 560 410 560" stroke="#f4f4f2" strokeWidth="30" fill="none" />
            </svg>
            {str(p, "label") && <div style={{ position: "absolute", left: safe.left, right: safe.right, top: safe.top + 140, textAlign: "center", fontFamily: SANS, fontSize: 36, color: "#c8b8a8", letterSpacing: 4 }}>{str(p, "label")}</div>}
          </AbsoluteFill>
        );
        break;
      case "title": {
        const o = interpolate(frame, [6, 30], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const ep = tl.series?.episode;
        body = (
          <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 40%, #1b2236, #05070d 80%)", opacity: o }}>
            <div style={{ position: "absolute", left: safe.left, right: safe.right, top: 700, textAlign: "center" }}>
              {ep ? <div style={{ fontFamily: SANS, fontSize: 44, color: "#8f9bb0", letterSpacing: 10, marginBottom: 30 }}>第{ep}話</div> : null}
              <div lang="ja" style={{ fontFamily: SERIF, fontSize: 92, lineHeight: 1.3, color: "#eef3fb", letterSpacing: 10, wordBreak: "auto-phrase" as React.CSSProperties["wordBreak"] }}>{tl.title}</div>
              {str(p, "subtitle") && <div style={{ marginTop: 36, fontFamily: SANS, fontSize: 36, color: "#8f9bb0", letterSpacing: 4 }}>{str(p, "subtitle")}</div>}
            </div>
            <div style={{ position: "absolute", left: safe.left, right: safe.right, bottom: safe.bottom + 20, textAlign: "center", fontFamily: SANS, fontSize: 26, lineHeight: 1.6, color: "#8f9bb0" }}>{tl.credits.join("　")}</div>
          </AbsoluteFill>
        );
        break;
      }
      case "text-card":
        body = (
          <AbsoluteFill style={{ background: "#05080f", alignItems: "center", justifyContent: "center" }}>
            <div lang="ja" style={{ maxWidth: 1080 - safe.left - safe.right, fontFamily: SANS, color: "#e8eef8", fontSize: 64, lineHeight: 1.5, letterSpacing: 5, textAlign: "center", wordBreak: "auto-phrase" as React.CSSProperties["wordBreak"] }}>{str(p, "text")}</div>
          </AbsoluteFill>
        );
        break;
      default:
        body = <Placeholder shot={shot} />;
    }
  }

  const next = tl.shots[tl.shots.indexOf(shot) + 1];
  const fadeIn = shot.transition === "fade-from-black" ? interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" }) : 1;
  const fadeOut = next?.transition === "fade-from-black" || shot.transition === "fade-to-black" ? interpolate(frame, [shot.durationFrames - 12, shot.durationFrames], [1, 0], { extrapolateLeft: "clamp" }) : 1;
  return (
    <AbsoluteFill style={{ opacity: Math.min(fadeIn, fadeOut), background: "#000" }}>
      <AbsoluteFill style={{ transform: shot.visual === "title" || shot.clip ? undefined : `scale(${push})` }}>{body}</AbsoluteFill>
      {shot.card && <Card text={shot.card} safe={safe} hook={shot.role === "hook"} />}
    </AbsoluteFill>
  );
};

/** 字幕：安全領域の下端の上に、左右の余白の内側で中央ぞろえ（長い台詞は折り返す）。 */
const Subtitles: React.FC<{ tl: Timeline; safe: SafeArea }> = ({ tl, safe }) => {
  const frame = useCurrentFrame();
  const t = frame / tl.fps;
  const cur = tl.shots.find((s) => s.lineTiming && t >= s.lineTiming.startSec && t <= s.lineTiming.startSec + s.lineTiming.seconds + 0.25);
  if (!cur?.lineTiming) return null;
  return (
    <div style={{ position: "absolute", left: safe.left, right: safe.right, bottom: safe.bottom + 24, display: "flex", justifyContent: "center" }}>
      <div lang="ja" style={{ textAlign: "center", fontFamily: SANS, fontWeight: 800, fontSize: 60, lineHeight: 1.3, color: cur.lineTiming.color, WebkitTextStroke: "12px #000", paintOrder: "stroke fill", textShadow: "0 3px 12px #000c", letterSpacing: 1, wordBreak: "auto-phrase" as React.CSSProperties["wordBreak"] }}>
        {cur.text}
      </div>
    </div>
  );
};

export const DramaShort: React.FC<{ timeline: Timeline }> = ({ timeline: tl }) => {
  const frame = useCurrentFrame();
  const safe = tl.safeArea ?? DEFAULT_SAFE;
  const shot = tl.shots.find((s) => frame >= s.startFrame && frame < s.startFrame + s.durationFrames);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {tl.shots.map((s) => (
        <Sequence key={s.id} from={s.startFrame} durationInFrames={s.durationFrames} name={s.id}>
          <ShotView shot={s} tl={tl} safe={safe} />
        </Sequence>
      ))}
      <Subtitles tl={tl} safe={safe} />
      {shot && !shot.clip && tl.storyboardLabel && (
        <div style={{ position: "absolute", left: safe.left, top: safe.top - 50, fontFamily: SANS, fontSize: 24, color: "#ffffff66", letterSpacing: 2 }}>
          {tl.storyboardLabel}　{shot.id}
        </div>
      )}
    </AbsoluteFill>
  );
};
