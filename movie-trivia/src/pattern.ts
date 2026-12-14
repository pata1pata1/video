// The look, pacing and voice credit fixed by the script's pattern
// (patterns/<pattern>/*.json). Add an entry here when a new pattern is made.
import { script } from "./current";
import config01 from "../patterns/pattern-01/config.json";
import design01 from "../patterns/pattern-01/design.json";
import subtitle01 from "../patterns/pattern-01/subtitle.json";
import thumbnail01 from "../patterns/pattern-01/thumbnail.json";
import voice01 from "../patterns/pattern-01/voice.json";
import config02 from "../patterns/pattern-02/config.json";
import design02 from "../patterns/pattern-02/design.json";
import subtitle02 from "../patterns/pattern-02/subtitle.json";
import thumbnail02 from "../patterns/pattern-02/thumbnail.json";
import voice02 from "../patterns/pattern-02/voice.json";
import config03 from "../patterns/pattern-03/config.json";
import design03 from "../patterns/pattern-03/design.json";
import subtitle03 from "../patterns/pattern-03/subtitle.json";
import thumbnail03 from "../patterns/pattern-03/thumbnail.json";
import voice03 from "../patterns/pattern-03/voice.json";
import config04 from "../patterns/pattern-04/config.json";
import design04 from "../patterns/pattern-04/design.json";
import subtitle04 from "../patterns/pattern-04/subtitle.json";
import thumbnail04 from "../patterns/pattern-04/thumbnail.json";
import voice04 from "../patterns/pattern-04/voice.json";
import config05 from "../patterns/pattern-05/config.json";
import design05 from "../patterns/pattern-05/design.json";
import subtitle05 from "../patterns/pattern-05/subtitle.json";
import thumbnail05 from "../patterns/pattern-05/thumbnail.json";
import voice05 from "../patterns/pattern-05/voice.json";
import config06 from "../patterns/pattern-06/config.json";
import design06 from "../patterns/pattern-06/design.json";
import subtitle06 from "../patterns/pattern-06/subtitle.json";
import thumbnail06 from "../patterns/pattern-06/thumbnail.json";
import voice06 from "../patterns/pattern-06/voice.json";

/** The settings every pattern has: keys found in both A and B, nested. */
type Common<A, B> = A extends readonly unknown[] ? A : A extends object ? (B extends object ? { [K in keyof A & keyof B]: Common<A[K], B[K]> } : A) : A;

/** Settings only some patterns have. */
type Design = Common<typeof design02, typeof design03> & {
  /** Text on accent fills (dark for bright neon colors). */
  color: { onAccent?: string };
  /** Font for numbers and Latin labels (Orbitron). */
  font: { display?: string };
  /** Grid lines and a glow (a CSS gradient) on the paper background. */
  paper?: { grid?: { color: string; size: number }; glow?: string };
  /** Neon glow on accent text and lines (blur in px). */
  glow?: { blur: number };
  /** HUD look: panels with cut corners and corner brackets. */
  panel?: { cut: number; fill: string };
  /** HUD rings and a scan line on the title screen; `tag` is the small Latin label over the title. */
  title: { hud?: boolean; tag?: string; mainColor?: string };
  /** "rank": a big rank ring instead of the chapter label; medals by rank. */
  chapterCard: { style?: string; badgeSize?: number; badgeLabel?: string; medals?: Record<string, string> };
  /** Text in the chapter tag's badge ("{n}位"); the number alone if not set. */
  chapterTag: { format?: string; style?: string };
  /** Credit top-left instead of top-right (when the chapter tag takes the right). */
  footageCredit: { left?: number };
  /** Worn-film look on footage (pattern-03): blur and saturation of the picture, grain, scratches, flicker, vignette; photos framed on a blurred copy. */
  film?: { blur: number; saturate: number; grain: number; scratches: number; flicker: number; vignette: number };
  /** Glowing keywords over footage (visual.words): one color per word in turn. */
  words?: { colors: string[]; size: number; staggerFrames: number };
  /** The ranking board (visual.board). */
  board?: { title: string; hidden: string; rowSize: number };
  /**
   * Panel look (pattern-01): real footage blurred behind everything, one
   * panel at a time above a heading band, short one-row subtitles (src/stage.tsx).
   */
  stage?: Stage;
  /** pattern-02: one big picture, a small name label and big subtitles (src/news.tsx). */
  news?: News;
};
export type NewsStatus = { label: string; color: string };
export type News = {
  screen: { creditSize: number; illustrative: string; illustrativePhoto: string; hideIllustrativeNotice?: boolean; source: string; dim: number; photoTop: number; photoHeight: number };
  label: { left: number; top: number; nameSize: number; subSize: number };
  status: Record<string, NewsStatus>;
  subtitle: { bottom: number; height: number };
  /** pattern-04 (tech comparison): product card, product nav, spec number and comparison table over the footage. */
  tech?: Tech;
  /** pattern-06 (CM): soft mincho subtitles rising in, a centered heading and an end card (src/news.tsx). */
  cm?: Cm;
};
export type Cm = {
  gold: string;
  ink: string;
  subtitle: { size: number; weight: number; letterSpacing: string; lineHeight: number; riseFrames: number; blur: number; shadow: string };
  bottomShade: string;
  heading: { kicker: string; kickerSize: number; kickerSpacing: string; size: number; subSize: number; line: number; shade: number };
  end: { paper: string; ink: string; soft: string; accent: string; kicker: string; kickerSize: number; nameSize: number; subSize: number; noteSize: number };
};
export type Tech = {
  panel: { fill: string; edge: string; radius: number };
  /** Extra darkening of the footage while a spec or comparison table is shown. */
  overlayDim: number;
  product: { left: number; top: number; makerSize: number; nameSize: number; tagSize: number; bar: number };
  nav: { right: number; top: number; size: number; gap: number };
  spec: { labelSize: number; valueSize: number; unitSize: number; noteSize: number };
  compare: { titleSize: number; headSize: number; cellSize: number; labelSize: number; width: number; rowHeight: number; noteSize: number };
};
export type Stage = {
  background: { blur: number; saturate: number; dim: number; zoomPerFrame: number; fadeFrames: number };
  note: { size: number; right: number; top: number; label: string; illustrative: string };
  panel: { left: number; right: number; top: number; bottom: number; fill: string; edge: string; edgeWidth: number };
  band: { top: number; height: number; size: number; fill: string; line: string; lineWidth: number };
  glow: string;
  headline: { titleSize: number; subSize: number; maxWidth: number; padding: string; centerY: number; gap: number };
  photo: { maxWidth: number; creditSize: number; illustrative: string; generated: string; source: string };
  findings: { tag: string; tagSize: number; headSize: number; bodySize: number; badge: string; badgeSize: number };
  data: { tag: string; tagSize: number; labelSize: number; valueSize: number };
  list: { headSize: number; bodySize: number; circle: number };
  staggerFrames: number;
};
type Pattern = {
  config: Common<typeof config02, typeof config03>;
  design: Design;
  /** chunk: a line is shown as short one-row pieces timed by their reading length (pattern-01). */
  subtitle: Common<typeof subtitle02, typeof subtitle03> & { border?: string; shadow?: string; chunk?: boolean };
  thumbnail: Common<Common<typeof thumbnail02, typeof thumbnail03>, typeof thumbnail01> & {
    /** Accent word and badge number colors (yellow if not set); a glow on the text; red specks. */
    color: { accentWord?: string; badgeBig?: string; question?: string };
    /** after: white lines under the accent word; question: one line in color.question; note: small text bottom-right (pattern-01). */
    layout: {
      textGlow?: string;
      splatter?: { count: number; color: string };
      after?: { size: number; outline: number };
      question?: { size: number; outline: number };
      note?: { size: number; right: number; bottom: number };
    };
  };
  voice: Common<typeof voice02, typeof voice03>;
};

const PATTERNS: Record<string, Pattern> = {
  "pattern-01": { config: config01, design: design01, subtitle: subtitle01, thumbnail: thumbnail01, voice: voice01 },
  "pattern-02": { config: config02, design: design02, subtitle: subtitle02, thumbnail: thumbnail02, voice: voice02 },
  "pattern-03": { config: config03, design: design03, subtitle: subtitle03, thumbnail: thumbnail03, voice: voice03 },
  "pattern-04": { config: config04, design: design04, subtitle: subtitle04, thumbnail: thumbnail04, voice: voice04 },
  "pattern-05": { config: config05, design: design05, subtitle: subtitle05, thumbnail: thumbnail05, voice: voice05 },
  "pattern-06": { config: config06, design: design06, subtitle: subtitle06, thumbnail: thumbnail06, voice: voice06 },
};

const id = (script as { pattern?: string }).pattern;
if (!id || !(id in PATTERNS)) throw new Error(`script "${(script as { id: string }).id}": unknown pattern "${id}" (add it to src/pattern.ts)`);

/**
 * Per-video subtitle override in the script (2026-11-23, user: 「スマホで見ると字幕が小さい 字幕は1行がいい」):
 * e.g. `"subtitle": { "chunk": true, "maxRowChars": 20, "fontSize": 72 }` shows one bigger row at a time
 * (pattern-03 and the other patterns drawn by src/components.tsx). Videos without it keep the pattern's values,
 * so existing videos and the regression fixture do not change. pattern-02 (src/news.tsx) also reads rowsPerPage.
 */
const SCRIPT_SUBTITLE = (script as { subtitle?: Partial<Pattern["subtitle"]> & { rowsPerPage?: number } }).subtitle;
export const PATTERN: Pattern = SCRIPT_SUBTITLE ? { ...PATTERNS[id], subtitle: { ...PATTERNS[id].subtitle, ...SCRIPT_SUBTITLE } } : PATTERNS[id];
