import { loadFont } from "@remotion/google-fonts/NotoSansJP";
import { Fragment, useMemo } from "react";
import { AbsoluteFill, Easing, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { CAPTION_CENTER, CAPTION_CENTER_FULL, CAPTION_CENTER_MID, FULL_SHADE, CAPTION_MAX_FONT, CAPTION_MAX_WIDTH, CAPTION_MID_MAX_FONT, CAPTION_MID_MAX_WIDTH, FULL_FRAME, MID_SHADE, HEIGHT, MAX_ZOOM, PANEL, VIDEO_BAND_BOX, VIDEO_PANEL, WIDTH } from "./layout";

const { fontFamily } = loadFont("normal", { weights: ["900"] });

export const FPS = 30;
const TAIL = 0.3; // seconds after the last word
const FADE = 10; // crossfade between images, frames

/** Caption roles (2026-12-08 user OK): basic (default), heading (title / chapter on a colored band), number (digits large in the accent color), warn (boxed notice). Emphasis words are {…} in any role. */
type CaptionStyle = "basic" | "heading" | "number" | "warn";
type Card = { text: string; image: string; start: number; end: number; style?: CaptionStyle };
/** The video (input/script.json) and its card timeline (audio/timeline.json), passed as props per render. */
export type ShortProps = { script: Record<string, unknown>; timeline: { duration: number; cards: Card[] }; footage?: Record<string, Footage> };
/** Free stock media fetched with `sm.mjs footage` (render props, from assets/asset-sources.json): a card's "image" names one. */
type Footage = { src: string; kind: "video" | "photo"; durationSeconds?: number };
export const totalFramesOf = (timeline: ShortProps["timeline"]) => Math.ceil((timeline.duration + TAIL) * FPS);

type Motion = { zoom: [number, number]; panX: [number, number] };
// Video panel mode: a card's "image" names an entry of script.json "clips" instead of a file in public/images/.
// A clip is a source range (from/to, s) stretched to the shot length, or a still frame (public/video/) pushed in.
type Clip = { from?: number; to?: number; still?: string; x?: number; zoom?: [number, number]; origin?: [number, number] };
type Video = { src: string; width: number; height: number };
type Options = {
  /** "full": pictures and footage fill the screen, captions sit on the picture (no band / panel border). Default: the framed look. */
  frame?: "panel" | "full";
  panel?: typeof PANEL;
  motion?: Record<string, Motion>;
  captionColor?: string;
  /** Fill color of caption words written as {…} (2026-12-07). Default: yellow. */
  captionAccent?: string;
  /** "center": big captions in the middle of the screen (sets 01 and 02, 2026-12-03). Default: the top band. */
  caption?: "top" | "center";
  /** Band color of "heading" captions. Default: captionColor. */
  headingColor?: string;
  /** Frame color of "warn" captions. Default: yellow. */
  warnColor?: string;
  video?: Video;
  clips?: Record<string, Clip>;
  footer?: string;
  /** Small credit line (e.g. "VOICEVOX:ずんだもん") shown over the last seconds at the bottom. Opt-in: unset = nothing drawn. */
  endCredit?: string;
};
const f = (s: number) => Math.round(s * FPS);

/** script.json footage.<key>.start for the card image "<key>.mp4" (0 when not set). */
const footageStart = (script: Record<string, unknown>, image: string) => {
  const entry = (script.footage as Record<string, { start?: number }> | undefined)?.[image.replace(/\.(mp4|jpg)$/, "")];
  return Math.max(0, Number(entry?.start ?? 0));
};

// consecutive cards on the same image form one shot
type Shot = { image: string; from: number; to: number };
function shotsOf(cards: Card[], totalFrames: number): Shot[] {
  const shots: Shot[] = [];
  for (const c of cards) {
    const last = shots[shots.length - 1];
    if (last && last.image === c.image) last.to = f(c.end);
    else shots.push({ image: c.image, from: f(c.start), to: f(c.end) });
  }
  if (shots.length > 0) shots[shots.length - 1].to = totalFrames;
  return shots;
}

// Default slow motions, used in turn unless script.json "motion" names one for the image.
const DEFAULT_MOTIONS: Motion[] = [
  { zoom: [1.0, MAX_ZOOM], panX: [0, 0] },
  { zoom: [MAX_ZOOM, 1.0], panX: [0, 0] },
  { zoom: [1.0, MAX_ZOOM], panX: [-6, 6] },
  { zoom: [MAX_ZOOM, 1.0], panX: [6, -6] },
];
const ORIGIN_Y = 85; // % of the panel: keeps the footer near its place

// The caption band and the panel border stay still; only the inside of the picture panel
// zooms / pans (clipped to the panel), so the image's headlines and footer never leave it.
const ShotView: React.FC<{ shot: Shot; index: number; options: Options }> = ({ shot, index, options }) => {
  const frame = useCurrentFrame();
  const panel = options.frame === "full" ? FULL_FRAME : (options.panel ?? PANEL);
  const len = shot.to - shot.from;
  const m = options.motion?.[shot.image] ?? DEFAULT_MOTIONS[index % DEFAULT_MOTIONS.length];
  const p = interpolate(frame, [0, len + FADE], [0, 1], { extrapolateRight: "clamp" });
  const scale = interpolate(p, [0, 1], m.zoom);
  const x = interpolate(p, [0, 1], m.panX);
  const opacity = index === 0 ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  const src = staticFile(`images/${shot.image}`);
  return (
    <AbsoluteFill style={{ opacity }}>
      <Img src={src} style={{ width: WIDTH, height: HEIGHT }} />
      <div style={{ position: "absolute", ...panel, overflow: "hidden" }}>
        <Img
          src={src}
          style={{
            position: "absolute",
            left: -panel.left,
            top: -panel.top,
            width: WIDTH,
            height: HEIGHT,
            transform: `translateX(${x}px) scale(${scale})`,
            transformOrigin: `${panel.left + panel.width / 2}px ${panel.top + (panel.height * ORIGIN_Y) / 100}px`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

// Video panel mode: the frame of a finished image (caption box, panel border, footer) is drawn here,
// and the panel shows the source video filling its height (sides cropped, "x" = crop position %).
const ClipView: React.FC<{ shot: Shot; index: number; options: Options }> = ({ shot, index, options }) => {
  const frame = useCurrentFrame();
  const clip = options.clips![shot.image];
  const video = options.video!;
  const p = VIDEO_PANEL;
  const srcW = video.width * (p.height / video.height);
  const len = shot.to - shot.from + FADE;
  const zoom = clip.zoom ?? (index % 2 ? [MAX_ZOOM, 1.0] : [1.0, MAX_ZOOM]);
  const scale = interpolate(frame, [0, len], zoom, { extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const opacity = index === 0 ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  const [ox, oy] = clip.origin ?? [50, 50];
  const style = {
    position: "absolute" as const,
    left: -(srcW - p.width) * ((clip.x ?? 50) / 100),
    top: 0,
    width: srcW,
    height: p.height,
    transform: `scale(${scale})`,
    transformOrigin: `${(srcW * ox) / 100}px ${(p.height * oy) / 100}px`,
  };
  return (
    <div style={{ position: "absolute", ...p, overflow: "hidden", opacity, backgroundColor: "#000" }}>
      {clip.still ? (
        <Img src={staticFile(`video/${clip.still}`)} style={style} />
      ) : (
        <OffthreadVideo
          src={staticFile(`video/${video.src}`)}
          muted
          trimBefore={f(clip.from!)}
          playbackRate={(clip.to! - clip.from!) / (len / FPS)}
          style={style}
        />
      )}
    </div>
  );
};

// Stock footage / photo card (`sm.mjs footage`): the caption band and the panel border are drawn here (as in video
// panel mode) and the footage covers the panel, moving with a slow zoom. A clip shorter than the shot is slowed down
// (to 0.5x at most); script.json footage.<key>.start (s) skips the clip's start.
const FootageView: React.FC<{ shot: Shot; index: number; footage: Footage; start: number; full?: boolean }> = ({ shot, index, footage, start, full }) => {
  const frame = useCurrentFrame();
  const p = full ? FULL_FRAME : VIDEO_PANEL;
  const len = shot.to - shot.from + FADE;
  const zoom = index % 2 ? [MAX_ZOOM, 1.0] : [1.0, MAX_ZOOM];
  const scale = interpolate(frame, [0, len], zoom, { extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  const opacity = index === 0 ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  const available = (footage.durationSeconds ?? Infinity) - start;
  const playbackRate = Math.max(0.5, Math.min(1, available / (len / FPS)));
  const style = { position: "absolute" as const, width: p.width, height: p.height, objectFit: "cover" as const, transform: `scale(${scale})` };
  return (
    <AbsoluteFill style={{ opacity, backgroundColor: "#050a18" }}>
      {full ? null : <div style={{ position: "absolute", ...VIDEO_BAND_BOX, borderRadius: 18, border: "2px solid rgba(90,150,255,0.45)", background: "linear-gradient(180deg,#0b1630,#081022)" }} />}
      <div style={{ position: "absolute", ...p, overflow: "hidden", backgroundColor: "#000" }}>
        {footage.kind === "video" ? (
          <OffthreadVideo src={staticFile(footage.src)} muted trimBefore={f(start)} playbackRate={playbackRate} style={style} />
        ) : (
          <Img src={staticFile(footage.src)} style={style} />
        )}
      </div>
      {full ? null : <div style={{ position: "absolute", left: p.left - 3, top: p.top - 3, width: p.width, height: p.height, border: "3px solid rgba(90,150,255,0.55)", borderRadius: 6 }} />}
    </AbsoluteFill>
  );
};

const VideoFrame: React.FC<{ options: Options }> = ({ options }) => {
  const p = VIDEO_PANEL;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", ...VIDEO_BAND_BOX, borderRadius: 18, border: "2px solid rgba(90,150,255,0.45)", background: "linear-gradient(180deg,#0b1630,#081022)" }} />
      <div style={{ position: "absolute", left: p.left - 3, top: p.top - 3, width: p.width, height: p.height, border: "3px solid rgba(90,150,255,0.55)", borderRadius: 6 }} />
      {options.footer ? (
        <div style={{ position: "absolute", left: p.left, top: p.top + p.height - 110, width: p.width, height: 110, background: "linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,0.75))" }}>
          <div style={{ position: "absolute", bottom: 26, width: "100%", textAlign: "center", color: "#dfe8ff", fontFamily, fontWeight: 900, fontSize: 30, letterSpacing: 2 }}>{options.footer}</div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// Vrew-style telop: white bold gothic with a thick colored outline, pops in small → full size.
// Always at the same place (CAPTION_CENTER), at most 2 lines, never moved per image.
// rough text width in em: half-width characters are narrower
const NUMBER_SCALE = 1.4;
const EMPHASIS_SCALE = 1.1;
// big = width factor of digits ("number" captions draw them larger)
const ems = (line: string, big = 1) => {
  let inside = false;
  return [...line].reduce((w, ch) => {
    if (ch === "{" || ch === "}") return (inside = ch === "{"), w;
    const base = /[0-9０-９.,%％]/.test(ch) ? 0.6 * big : /[\x20-\x7e]/.test(ch) ? 0.6 : 1;
    return w + base * (inside ? EMPHASIS_SCALE : 1);
  }, 0);
};
// "number" captions: digits (with % and decimal marks) larger in the accent color; units stay normal.
const numbered = (text: string, accent: string, on: boolean, key: string) =>
  on
    ? text.split(/([0-9０-９][0-9０-９.,%％]*)/u).filter(Boolean).map((p, j) =>
        /^[0-9０-９]/u.test(p) ? (
          <span key={`${key}-${j}`} style={{ color: accent, fontSize: `${NUMBER_SCALE}em` }}>{p}</span>
        ) : (
          <Fragment key={`${key}-${j}`}>{p}</Fragment>
        ),
      )
    : text;
// {…} in a caption = words filled with the accent color, a size larger (2026-12-07 / 12-08); the rest stays white.
const painted = (text: string, accent: string, numbers = false) =>
  text.split(/(\{[^}]*\})/u).filter(Boolean).map((part, i) =>
    part.startsWith("{") && part.endsWith("}") ? (
      <span key={i} style={{ color: accent, fontSize: `${EMPHASIS_SCALE}em` }}>{part.slice(1, -1)}</span>
    ) : (
      <Fragment key={i}>{numbered(part, accent, numbers, String(i))}</Fragment>
    ),
  );
const Telop: React.FC<{ text: string; color: string; accent: string; mid?: boolean; full?: boolean; role?: CaptionStyle; band?: string; warn?: string }> = ({ text, color, accent, mid, full, role = "basic", band, warn }) => {
  const center = mid ? CAPTION_CENTER_MID : full ? CAPTION_CENTER_FULL : CAPTION_CENTER;
  const fontSize = Math.min(mid ? CAPTION_MID_MAX_FONT : CAPTION_MAX_FONT, Math.floor((mid ? CAPTION_MID_MAX_WIDTH : CAPTION_MAX_WIDTH) / Math.max(...text.split("\n").map((l) => ems(l, role === "number" ? NUMBER_SCALE : 1) * (role === "heading" || role === "warn" ? 1.12 : 1)))));
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 260, mass: 0.6 } });
  const scale = interpolate(pop, [0, 1], [0.6, 1]);
  const opacity = interpolate(frame, [0, 3], [0, 1], { extrapolateRight: "clamp" });
  const boxWidth = WIDTH - 88;
  // heading: slides in from the left on a solid band; warn: a dark box with a colored frame
  const slide = role === "heading" ? interpolate(pop, [0, 1], [-60, 0]) : 0;
  const boxed = role === "heading" || role === "warn";
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: center.x - boxWidth / 2,
          top: center.y,
          transform: boxed ? `translate(${slide}px, -50%) scale(${role === "heading" ? 1 : scale})` : `translateY(-50%) scale(${scale})`,
          opacity,
          width: boxWidth,
          textAlign: "center",
          whiteSpace: "pre-line",
          fontFamily,
          fontWeight: 900,
          fontSize,
          lineHeight: 1.12,
          color: "#ffffff",
          WebkitTextStroke: `${Math.round(fontSize * 0.22)}px ${color}`,
          paintOrder: "stroke fill",
          filter: "drop-shadow(0 4px 6px rgba(0,0,0,0.6))",
        }}
      >
        {boxed ? (
          <span
            style={{
              display: "inline-block",
              padding: "0.12em 0.45em",
              borderRadius: role === "warn" ? 10 : 4,
              background: role === "heading" ? band ?? color : "rgba(10,10,14,0.78)",
              border: role === "warn" ? `8px solid ${warn ?? "#ffd400"}` : "none",
              WebkitTextStroke: role === "heading" ? "0px transparent" : undefined,
            }}
          >
            {painted(text, accent)}
          </span>
        ) : (
          painted(text, accent, role === "number")
        )}
      </div>
    </AbsoluteFill>
  );
};

// endCredit: the last 4 s (whole video if shorter).
const END_CREDIT_FRAMES = 4 * FPS;

export const Short: React.FC<ShortProps> = ({ script, timeline, footage }) => {
  const options = script as unknown as Options;
  const cards = timeline.cards;
  const totalFrames = totalFramesOf(timeline);
  const shots = useMemo(() => shotsOf(cards, totalFrames), [cards, totalFrames]);
  const color = options.captionColor ?? "#c8102e";
  const mid = options.caption === "center";
  return (
    <AbsoluteFill style={{ backgroundColor: "#050a18" }}>
      {shots.map((s, i) => (
        <Sequence key={`${s.image}-${i}`} from={s.from} durationInFrames={s.to - s.from + (i < shots.length - 1 ? FADE : 0)}>
          {footage?.[s.image] ? (
            <FootageView shot={s} index={i} footage={footage[s.image]} start={footageStart(script, s.image)} full={options.frame === "full"} />
          ) : options.clips ? (
            <ClipView shot={s} index={i} options={options} />
          ) : (
            <ShotView shot={s} index={i} options={options} />
          )}
        </Sequence>
      ))}
      {options.clips ? <VideoFrame options={options} /> : null}
      {mid ? (
        <div style={{ position: "absolute", left: 0, top: MID_SHADE.top, width: WIDTH, height: MID_SHADE.height, background: `linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,${MID_SHADE.from}) 30%,rgba(0,0,0,${MID_SHADE.from}) 70%,rgba(0,0,0,0))` }} />
      ) : options.frame === "full" ? (
        <div style={{ position: "absolute", left: 0, top: FULL_SHADE.top, width: WIDTH, height: FULL_SHADE.height, background: `linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,${FULL_SHADE.from}) 30%,rgba(0,0,0,${FULL_SHADE.from}) 70%,rgba(0,0,0,0))` }} />
      ) : null}
      {cards.map((c, i) => (
        <Sequence key={i} from={f(c.start)} durationInFrames={(i < cards.length - 1 ? f(c.end) : totalFrames) - f(c.start)}>
          <Telop text={c.text} color={color} accent={options.captionAccent ?? "#ffe14d"} mid={mid} full={options.frame === "full"} role={c.style} band={options.headingColor} warn={options.warnColor} />
        </Sequence>
      ))}
      {options.endCredit ? (
        <Sequence from={Math.max(0, totalFrames - END_CREDIT_FRAMES)} durationInFrames={Math.min(totalFrames, END_CREDIT_FRAMES)}>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 340, textAlign: "center", color: "rgba(255,255,255,0.92)", fontFamily, fontWeight: 700, fontSize: 40, letterSpacing: 1, textShadow: "0 0 6px rgba(0,0,0,0.9), 0 2px 4px rgba(0,0,0,0.9)" }}>{options.endCredit}</div>
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};
