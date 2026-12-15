// ai-drama の描画。カットの時刻・台詞・モーラは audio/timeline.json（ad.mjs voices が実際の音声から作る）。
// clip のあるカットはその映像（生成・提供。音は使わない）を、無いカットは絵コンテ（仮素材）を描く。
import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, interpolate, random, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { AtDesk, Bust, type Character, type Expression } from "./Character";

type LineTiming = { startSec: number; seconds: number; moras: [number, number][]; color: string; speaker: string; character: string | null };
type Props = Record<string, unknown>;
type PhoneData = {
  label?: string; text?: string; endedText?: string; title?: string; caller?: string; number?: string; time?: string;
  ownLabel?: string; ownNumber?: string; footer?: string; header?: string;
};
export type Shot = {
  id: string; scene?: string; visual: string; character?: string; card?: string; transition?: string;
  expression?: Expression; intensity?: string; lookAtPhone?: boolean; phone?: PhoneData; props?: Props; vehicleAt?: number;
  speaker?: string; text?: string; startFrame: number; durationFrames: number; lineTiming?: LineTiming;
  clip?: { src: string; playbackRate: number } | null;
};
export type Timeline = {
  version: number; fps: number; width: number; height: number; totalFrames: number; title: string; storyboardLabel: string;
  credits: string[]; characters: Record<string, Character>; shots: Shot[];
};

const SANS = '"Yu Gothic UI", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';
const SERIF = '"Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "Noto Serif JP", serif';
const BAR = 64; // シネマ風の上下の黒帯
const str = (p: Props | undefined, k: string, d = "") => (typeof p?.[k] === "string" ? (p[k] as string) : d);
const bool = (p: Props | undefined, k: string, d: boolean) => (typeof p?.[k] === "boolean" ? (p[k] as boolean) : d);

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

const Rain: React.FC<{ count?: number; color?: string; seed?: string }> = ({ count = 90, color = "#9fc7ff", seed = "r" }) => {
  const frame = useCurrentFrame();
  return (
    <svg width="100%" height="100%" style={{ position: "absolute", inset: 0 }}>
      {Array.from({ length: count }, (_, i) => {
        const x = random(`${seed}x${i}`) * 1920;
        const speed = 28 + random(`${seed}s${i}`) * 22;
        const y = ((random(`${seed}y${i}`) * 1200 + frame * speed) % 1250) - 100;
        return <line key={i} x1={x} y1={y} x2={x - 6} y2={y + 38} stroke={color} strokeOpacity={0.25 + random(`${seed}o${i}`) * 0.3} strokeWidth={2} />;
      })}
    </svg>
  );
};

const Card: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [8, 20, 70, 85], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", left: 110, top: BAR + 60, fontFamily: SANS, fontSize: 44, color: "#e8eef8", letterSpacing: 6, opacity: o, textShadow: "0 2px 12px #000", background: "#05080fb3", padding: "10px 26px", borderRadius: 8 }}>
      {text}
    </div>
  );
};

const Window: React.FC<{ dim?: number }> = ({ dim = 1 }) => (
  <div style={{ position: "absolute", left: 1180, top: 140, width: 560, height: 520, background: "linear-gradient(#0b1630, #142650)", border: "14px solid #1c1c22", opacity: dim, overflow: "hidden" }}>
    {Array.from({ length: 26 }, (_, i) => (
      <div key={i} style={{ position: "absolute", left: random(`b${i}`) * 520, top: 220 + random(`c${i}`) * 260, width: 18 + random(`d${i}`) * 30, height: 18 + random(`d${i}`) * 30, borderRadius: "50%", background: random(`e${i}`) > 0.5 ? "#ffcf7a" : "#7fb2ff", opacity: 0.35, filter: "blur(6px)" }} />
    ))}
    <div style={{ position: "absolute", left: 270, top: 0, width: 14, height: 520, background: "#1c1c22" }} />
  </div>
);

const Room: React.FC<{ character?: Character; clock: string; mood: string; phoneAtEar: boolean; seed: string }> = ({ character, clock, mood, phoneAtEar, seed }) => {
  const dim = mood === "dim";
  return (
    <AbsoluteFill style={{ background: dim ? "radial-gradient(circle at 45% 60%, #1f2330 0%, #08090d 70%)" : "radial-gradient(circle at 45% 60%, #1d2a44 0%, #0a0e18 70%)" }}>
      <Window dim={dim ? 0.8 : 1} />
      {clock && <div style={{ position: "absolute", left: 1290, top: 690, width: 340, padding: "6px 0", textAlign: "center", fontFamily: "Consolas, monospace", fontSize: 54, color: "#ff5f5f", background: "#111", border: "4px solid #222", letterSpacing: 4 }}>{clock}</div>}
      {character && (
        <div style={{ position: "absolute", left: 140, top: 250, width: 900, height: 700 }}>
          <AtDesk look={character.look} phoneAtEar={phoneAtEar} screenGlow={dim ? "#b8c2d6" : "#7fc4ff"} idSuffix={seed} />
        </div>
      )}
      <Rain seed={seed} count={70} />
    </AbsoluteFill>
  );
};

const PhoneScreen: React.FC<{ children: React.ReactNode; shake?: number; scale?: number }> = ({ children, shake = 0, scale = 1 }) => {
  const frame = useCurrentFrame();
  const dx = shake ? Math.sin(frame * 2.7) * shake : 0;
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 55%, #3a2a20 0%, #120c09 75%)", alignItems: "center", justifyContent: "center" }}>
      <div style={{ transform: `translateX(${dx}px) scale(${scale})`, width: 430, height: 860, borderRadius: 56, background: "#0d0f14", border: "10px solid #23262e", boxShadow: "0 0 80px #4aa3ff44", position: "relative", overflow: "hidden", fontFamily: SANS, color: "#eef3fb" }}>
        {children}
      </div>
    </AbsoluteFill>
  );
};

const Waveform: React.FC<{ lt?: LineTiming; fps: number; strong?: boolean; label: string }> = ({ lt, fps, strong, label }) => {
  const frame = useCurrentFrame();
  const t = frame / fps; // seconds from the shot start (lt is shot-relative here)
  const speaking = lt ? t >= lt.startSec && t <= lt.startSec + lt.seconds : false;
  const m = lt ? Math.max(mouthAt(t, lt), speaking ? 0.14 : 0) : 0; // 台詞の間でも話している間は少し揺らす
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 50%, #0d2540 0%, #03060c 70%)", alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", height: 400 }}>
        {Array.from({ length: 48 }, (_, i) => {
          const env = Math.sin((Math.PI * (i + 1)) / 49);
          const h = 8 + env * (m * (strong ? 330 : 240) * (0.55 + 0.45 * random(`w${i}-${Math.floor(frame / 2)}`)));
          return <div key={i} style={{ width: 14, height: h, borderRadius: 7, background: strong ? "#c5f0ff" : "#6fd0ff", boxShadow: `0 0 ${strong ? 30 : 16}px #4fc3ff` }} />;
        })}
      </div>
      {label && <div style={{ position: "absolute", top: BAR + 70, fontFamily: SANS, fontSize: 34, color: "#8fb9d9", letterSpacing: 8 }}>{label}</div>}
    </AbsoluteFill>
  );
};

const LIGHT: Record<string, { bg: string; rim: string; rain: boolean }> = {
  night: { bg: "radial-gradient(circle at 70% 40%, #1b2b4a, #05070d 75%)", rim: "#5fb8ff", rain: true },
  dark: { bg: "radial-gradient(circle at 70% 40%, #0f1a2e, #020306 75%)", rim: "#5fb8ff", rain: true },
  dim: { bg: "radial-gradient(circle at 70% 40%, #262b38, #07080c 75%)", rim: "#b8c2d6", rain: true },
  morning: { bg: "linear-gradient(#a9c3d8, #e7eef3)", rim: "#fff3d6", rain: false },
};

const Placeholder: React.FC<{ shot: Shot }> = ({ shot }) => (
  <AbsoluteFill style={{ background: "#141821", alignItems: "center", justifyContent: "center", fontFamily: SANS, color: "#9aa7ba" }}>
    <div style={{ fontSize: 40, letterSpacing: 4 }}>{shot.id}　{shot.visual}</div>
    <div style={{ fontSize: 28, marginTop: 20 }}>{str(shot.props, "text", "（この絵はまだ用意されていません）")}</div>
  </AbsoluteFill>
);

const ShotView: React.FC<{ shot: Shot; tl: Timeline }> = ({ shot, tl }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tAbs = (shot.startFrame + frame) / fps;
  const mouth = mouthAt(tAbs, shot.lineTiming);
  const blink = frame % 97 < 3;
  const push = interpolate(frame, [0, shot.durationFrames], [1, 1.045]);
  const lt = shot.lineTiming ? { ...shot.lineTiming, startSec: shot.lineTiming.startSec - shot.startFrame / fps } : undefined;
  const ch = shot.character ? tl.characters[shot.character] : undefined;
  const p = shot.props;
  const phone = shot.phone ?? {};

  let body: React.ReactNode;
  if (shot.clip) {
    body = <OffthreadVideo src={staticFile(shot.clip.src)} muted playbackRate={shot.clip.playbackRate} style={{ width: "100%", height: "100%", objectFit: "cover" }} />;
  } else {
    switch (shot.visual) {
      case "room-wide":
        body = <Room character={ch} clock={str(p, "clock")} mood={str(p, "mood", "night")} phoneAtEar={bool(p, "phoneAtEar", false)} seed={shot.id} />;
        break;
      case "phone-ring": {
        const pulse = 0.6 + 0.4 * Math.sin(frame / 3);
        body = (
          <PhoneScreen shake={frame > 6 ? 5 : 0}>
            <div style={{ position: "absolute", top: 160, width: "100%", textAlign: "center", fontSize: 30, color: "#9aa7ba" }}>{phone.label ?? "着信"}</div>
            <div style={{ position: "absolute", top: 230, width: "100%", textAlign: "center", fontSize: 64, fontWeight: 700 }}>{phone.text}</div>
            <div style={{ position: "absolute", bottom: 120, left: 70, width: 110, height: 110, borderRadius: "50%", background: "#d9453b" }} />
            <div style={{ position: "absolute", bottom: 120, right: 70, width: 110, height: 110, borderRadius: "50%", background: "#2fbf5b", opacity: pulse, boxShadow: `0 0 ${40 * pulse}px #2fbf5b` }} />
          </PhoneScreen>
        );
        break;
      }
      case "character-close": {
        const light = LIGHT[str(p, "light", shot.expression === "dark" ? "dark" : "night")] ?? LIGHT.night;
        const phoneAtEar = bool(p, "phoneAtEar", true) && !shot.lookAtPhone;
        body = (
          <AbsoluteFill style={{ background: light.bg }}>
            {light.rain && <Rain seed={`c${shot.id}`} count={30} color="#6d8fbf" />}
            <div style={{ position: "absolute", left: 560, top: 120, width: 800, height: 900, filter: shot.expression === "dark" ? "brightness(0.55)" : undefined }}>
              <Bust look={ch?.look} expression={shot.expression ?? "neutral"} mouth={mouth} blink={blink} phoneAtEar={phoneAtEar} light={light.rim} idSuffix={shot.id} />
            </div>
            {shot.lookAtPhone && <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 100%, #6fb8ff55 0%, #00000000 55%)" }} />}
          </AbsoluteFill>
        );
        break;
      }
      case "voice":
        body = <Waveform lt={lt} fps={fps} strong={shot.intensity === "strong"} label={str(p, "label")} />;
        break;
      case "prop-closeup": {
        const sleeve = ch?.look?.outfit?.color ?? "#1f2d4d";
        const skin = ch?.look?.skin ?? "#e8c4a6";
        body = (
          <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 60%, #3a2a20, #0c0806 75%)", alignItems: "center", justifyContent: "center" }}>
            <svg viewBox="0 0 800 600" width="1100" height="825">
              <ellipse cx="400" cy="520" rx="330" ry="40" fill="#00000066" />
              <rect x="250" y="170" width="260" height="330" rx="26" fill="#f4f4f2" />
              <ellipse cx="380" cy="172" rx="130" ry="26" fill="#3b2416" />
              <ellipse cx="380" cy="172" rx="130" ry="26" fill="none" stroke="#e6e6e3" strokeWidth="8" />
              <path d="M510 240 C600 240 600 400 510 400" stroke="#f4f4f2" strokeWidth="30" fill="none" />
              <path d="M520 250 C560 230 610 250 620 300 C630 360 600 410 560 420 L520 400 Z" fill={skin} />
              <path d="M600 260 L800 200 L800 460 L600 420 Z" fill={sleeve} />
            </svg>
            {str(p, "label") && <div style={{ position: "absolute", left: 140, top: BAR + 60, fontFamily: SANS, fontSize: 30, color: "#c8b8a8", letterSpacing: 4 }}>{str(p, "label")}</div>}
          </AbsoluteFill>
        );
        break;
      }
      case "phone-log": {
        const showLog = frame > fps * 1.4;
        const o = interpolate(frame, [fps * 1.4, fps * 1.9], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        body = (
          <PhoneScreen scale={interpolate(frame, [0, shot.durationFrames], [1, 1.12])}>
            {!showLog ? (
              <div style={{ position: "absolute", top: 360, width: "100%", textAlign: "center", fontSize: 46, color: "#d9453b" }}>{phone.endedText ?? "通話終了"}</div>
            ) : (
              <div style={{ opacity: o, padding: "120px 34px" }}>
                <div style={{ fontSize: 30, color: "#9aa7ba", marginBottom: 30 }}>{phone.title ?? "通話履歴"}</div>
                <div style={{ background: "#1a1f2a", borderRadius: 18, padding: 26, border: "2px solid #d9453b" }}>
                  <div style={{ fontSize: 24, color: "#9aa7ba" }}>発信者</div>
                  <div style={{ fontSize: 44, fontWeight: 700, color: "#ff6b61" }}>{phone.caller}</div>
                  {phone.number && <div style={{ fontSize: 28, marginTop: 10, color: "#ffd9d6", letterSpacing: 1, whiteSpace: "nowrap" }}>{phone.number}</div>}
                  <div style={{ fontSize: 26, marginTop: 12, color: "#dfe7f3" }}>{phone.time}</div>
                </div>
                {phone.ownNumber && (
                  <div style={{ marginTop: 22, background: "#141821", borderRadius: 14, padding: "16px 22px" }}>
                    <div style={{ fontSize: 22, color: "#9aa7ba" }}>{phone.ownLabel ?? "この電話の番号"}</div>
                    <div style={{ fontSize: 26, color: "#ffd9d6", letterSpacing: 1, whiteSpace: "nowrap" }}>{phone.ownNumber}</div>
                  </div>
                )}
                {phone.footer && <div style={{ marginTop: 24, fontSize: 24, color: "#6f7a8c" }}>{phone.footer}</div>}
              </div>
            )}
          </PhoneScreen>
        );
        break;
      }
      case "street-wide":
      case "street-vehicle": {
        const vehicle = shot.visual === "street-vehicle";
        const tt = frame / fps - (shot.vehicleAt ?? 1.4);
        const vx = interpolate(tt, [-0.2, 0.55], [-1200, 2200], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const shake = vehicle && tt > 0 && tt < 0.7 ? Math.sin(frame * 3.1) * 10 : 0;
        body = (
          <AbsoluteFill style={{ background: "linear-gradient(#b7cde0 0%, #e9eff3 55%, #6b7077 55%)", transform: `translateY(${shake}px)` }}>
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} style={{ position: "absolute", left: i * 290 - 40, top: 160 + (i % 3) * 60, width: 240, height: 440 - (i % 3) * 60, background: i % 2 ? "#8b98a8" : "#9fabba" }} />
            ))}
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} style={{ position: "absolute", left: 380 + i * 130, top: 640, width: 80, height: 300, background: "#e8e8e4", transform: "skewX(-18deg)" }} />
            ))}
            <div style={{ position: "absolute", left: 1640, top: 300, width: 90, height: 170, background: "#222", borderRadius: 10 }}>
              <div style={{ margin: "18px auto", width: 54, height: 54, borderRadius: "50%", background: "#3a1a1a" }} />
              <div style={{ margin: "0 auto", width: 54, height: 54, borderRadius: "50%", background: "#3ff58a", boxShadow: "0 0 30px #3ff58a" }} />
            </div>
            <div style={{ position: "absolute", left: 1680, top: 470, width: 12, height: 200, background: "#333" }} />
            {/* 車両は奥の車道（人物より先に描く＝人物が手前） */}
            {vehicle && (
              <div style={{ position: "absolute", left: vx, top: 360, width: 1100, height: 420, filter: "blur(5px)" }}>
                <div style={{ position: "absolute", left: 0, top: 0, width: 820, height: 340, background: "#d8d8d2", border: "8px solid #555" }} />
                <div style={{ position: "absolute", left: 820, top: 90, width: 260, height: 250, background: "#c33", borderRadius: "0 40px 0 0" }} />
                <div style={{ position: "absolute", left: 120, top: 320, width: 120, height: 120, borderRadius: "50%", background: "#111" }} />
                <div style={{ position: "absolute", left: 860, top: 320, width: 120, height: 120, borderRadius: "50%", background: "#111" }} />
              </div>
            )}
            {ch && (
              <div style={{ position: "absolute", left: 40, top: 560, width: 440, height: 495 }}>
                <Bust look={ch.look} expression={shot.expression ?? "shock"} light="#fff3d6" idSuffix={shot.id} />
              </div>
            )}
          </AbsoluteFill>
        );
        break;
      }
      case "phone-message": {
        const text = phone.text ?? "";
        const chars = Math.floor(interpolate(frame, [fps * 0.4, fps * 1.5], [0, text.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
        body = (
          <PhoneScreen shake={frame > fps * 0.3 && frame < fps * 1.0 ? 4 : 0}>
            <div style={{ padding: "110px 30px" }}>
              <div style={{ fontSize: 28, color: "#9aa7ba", marginBottom: 26 }}>{phone.header ?? "メッセージ"}</div>
              <div lang="ja" style={{ background: "#2d6cdf", borderRadius: 26, padding: "26px 28px", fontSize: 38, lineHeight: 1.5, minHeight: 60, wordBreak: "auto-phrase" as React.CSSProperties["wordBreak"] }}>{text.slice(0, chars)}</div>
            </div>
          </PhoneScreen>
        );
        break;
      }
      case "title": {
        const o = interpolate(frame, [10, 40], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const bgChar = typeof p?.backdropCharacter === "string" ? tl.characters[p.backdropCharacter as string] : undefined;
        body = (
          <AbsoluteFill style={{ background: "#000", alignItems: "center", justifyContent: "center", opacity: o }}>
            {/* 全面の黒にしない（QC の黒画面判定と余韻のため、背景をぼかして残す） */}
            <AbsoluteFill style={{ filter: "blur(14px) brightness(0.55)", transform: "scale(1.08)" }}>
              <Room character={bgChar} clock={str(p, "backdropClock")} mood={str(p, "backdropMood", "dim")} phoneAtEar={false} seed={`t${shot.id}`} />
            </AbsoluteFill>
            <div style={{ position: "relative", fontFamily: SERIF, fontSize: 108, color: "#eef3fb", letterSpacing: 18 }}>{tl.title}</div>
            {str(p, "subtitle") && <div style={{ position: "relative", marginTop: 40, fontFamily: SANS, fontSize: 30, color: "#8f9bb0", letterSpacing: 6 }}>{str(p, "subtitle")}</div>}
            <div style={{ position: "absolute", bottom: BAR + 50, fontFamily: SANS, fontSize: 26, color: "#8f9bb0", letterSpacing: 2 }}>{tl.credits.join("　")}</div>
          </AbsoluteFill>
        );
        break;
      }
      case "text-card":
        body = (
          <AbsoluteFill style={{ background: "#05080f", alignItems: "center", justifyContent: "center", fontFamily: SANS, color: "#e8eef8", fontSize: 56, letterSpacing: 6 }}>
            {str(p, "text")}
          </AbsoluteFill>
        );
        break;
      default:
        body = <Placeholder shot={shot} />;
    }
  }

  const next = tl.shots[tl.shots.indexOf(shot) + 1];
  const fadeIn = shot.transition === "fade-from-black" ? interpolate(frame, [0, 15], [0, 1], { extrapolateRight: "clamp" }) : 1;
  const fadeOut =
    next?.transition === "fade-from-black" || shot.transition === "fade-to-black"
      ? interpolate(frame, [shot.durationFrames - 12, shot.durationFrames], [1, 0], { extrapolateLeft: "clamp" })
      : 1;
  return (
    <AbsoluteFill style={{ opacity: Math.min(fadeIn, fadeOut), background: "#000" }}>
      <AbsoluteFill style={{ transform: shot.visual === "title" || shot.clip ? undefined : `scale(${push})` }}>{body}</AbsoluteFill>
      {shot.card && <Card text={shot.card} />}
    </AbsoluteFill>
  );
};

const Subtitles: React.FC<{ tl: Timeline }> = ({ tl }) => {
  const frame = useCurrentFrame();
  const t = frame / tl.fps;
  const cur = tl.shots.find((s) => s.lineTiming && t >= s.lineTiming.startSec && t <= s.lineTiming.startSec + s.lineTiming.seconds + 0.25);
  if (!cur?.lineTiming) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: BAR + 40, textAlign: "center", fontFamily: SANS, fontWeight: 700, fontSize: 54, color: cur.lineTiming.color, WebkitTextStroke: "10px #000", paintOrder: "stroke fill", textShadow: "0 3px 12px #000c", letterSpacing: 2 }}>
      {cur.text}
    </div>
  );
};

export const Drama: React.FC<{ timeline: Timeline }> = ({ timeline: tl }) => {
  const frame = useCurrentFrame();
  const shot = tl.shots.find((s) => frame >= s.startFrame && frame < s.startFrame + s.durationFrames);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {tl.shots.map((s) => (
        <Sequence key={s.id} from={s.startFrame} durationInFrames={s.durationFrames} name={s.id}>
          <ShotView shot={s} tl={tl} />
        </Sequence>
      ))}
      <Subtitles tl={tl} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: BAR, background: "#000" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: BAR, background: "#000" }} />
      {shot && !shot.clip && tl.storyboardLabel && (
        <div style={{ position: "absolute", left: 24, top: 16, fontFamily: SANS, fontSize: 22, color: "#ffffff66", letterSpacing: 2 }}>
          {tl.storyboardLabel}　{shot.id}
        </div>
      )}
    </AbsoluteFill>
  );
};
