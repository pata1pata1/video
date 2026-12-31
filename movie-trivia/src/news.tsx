import React from "react";
import { AbsoluteFill, Audio, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { usePop } from "./components";
import { type Cm, type News, PATTERN, type Tech } from "./pattern";
import { AUDIO_SRC, captionCues, lineStart, mediaFor, type MediaSource, NARRATION, type ProductEntry, type RosterEntry, SCRIPT, type Visual, videoFrameFile, voiceCreditLine } from "./timeline";
import { color, font } from "./theme";

/**
 * pattern-02 (design.news): one big picture (the person's photo, or footage),
 * a small name label top-left, and big subtitles. Nothing else on screen, so
 * the viewer does not tire (the user's rule, 2026-11-16).
 */
const N = () => PATTERN.design.news as News;
const FADE = PATTERN.config.transition.fadeFrames;
const LEAD = PATTERN.config.transition.visualLeadSeconds;
const SUB = PATTERN.subtitle;

// ---------------------------------------------------------------- timeline

/** The label top-left: a person (from the roster) or a plain heading. */
type Label = { kind: "person"; entry: RosterEntry } | { kind: "heading"; title: string; sub?: string; raw?: string; end?: boolean } | { kind: "product"; entry: ProductEntry };
/** pattern-04: what is shown in the middle (a spec number or a comparison table). */
type Center = { kind: "spec"; spec: NonNullable<Visual["spec"]> } | { kind: "compare"; compare: NonNullable<Visual["compare"]> };
const T = () => {
  const t = N().tech;
  if (!t) throw new Error("product / spec / compare / focus need design.news.tech (pattern-04)");
  return t as Tech;
};
const PRODUCTS = new Map((SCRIPT.products ?? []).map((p) => [p.id, p]));
const productOf = (id: string, where: string): ProductEntry => {
  const p = PRODUCTS.get(id);
  if (!p) throw new Error(`${where}: no product "${id}" (add it to "products" in the script)`);
  return p;
};
type Span<T> = { value: T; from: number; to: number };

const ROSTER = new Map((SCRIPT.roster ?? []).map((r) => [r.id, r]));
const entryOf = (id: string, where: string): RosterEntry => {
  const r = ROSTER.get(id);
  if (!r) throw new Error(`${where}: no roster entry "${id}" (add it to "roster" in the script)`);
  if (!(r.status in N().status)) throw new Error(`roster "${id}": unknown status "${r.status}" (design.news.status)`);
  return r;
};

/** Consecutive equal values joined into spans [from, to) in seconds. */
function spans<T>(events: { at: number; value: T }[]): Span<T>[] {
  const out: Span<T>[] = [];
  for (const e of events) {
    const last = out[out.length - 1];
    if (last && JSON.stringify(last.value) === JSON.stringify(e.value)) continue;
    if (last) last.to = e.at;
    out.push({ value: e.value, from: e.at, to: NARRATION.durationSeconds });
  }
  return out;
}

const timeline = (() => {
  const media: { at: number; value: string }[] = [];
  const labels: { at: number; value: Label | null }[] = [];
  const centers: { at: number; value: Center | null }[] = [];
  const focus: { at: number; value: string }[] = [];
  let first = true;
  // built at import, so only for pattern-02 / pattern-04 scripts (other patterns import this module too)
  if (!PATTERN.design.news) return { media: spans(media), labels: spans(labels), centers: spans(centers), focus: spans(focus) };
  for (const scene of SCRIPT.scenes) {
    for (const line of scene.lines) {
      const at = first ? 0 : lineStart(line.id) - LEAD;
      const v = line.visual ?? {};
      if (first && !v.footage) throw new Error(`${line.id}: the first line needs footage`);
      first = false;
      if (v.footage) media.push({ at, value: v.footage });
      // a label stays until another label, `clear`, or new footage without one
      if (v.profile) labels.push({ at, value: { kind: "person", entry: entryOf(v.profile, line.id) } });
      else if (v.product) labels.push({ at, value: { kind: "product", entry: productOf(v.product, line.id) } });
      else if (v.headline) labels.push({ at, value: { kind: "heading", title: v.headline.title.replace(/\n/g, " "), sub: v.headline.sub, raw: v.headline.title, end: scene.kind === "ending" } });
      else if (v.clear || v.footage) labels.push({ at, value: null });
      // the middle (pattern-04) stays until another spec/table, `clear`, or new footage
      if (v.spec) centers.push({ at, value: { kind: "spec", spec: v.spec } });
      else if (v.compare) {
        for (const c of v.compare.columns) productOf(c, line.id);
        for (const r of v.compare.rows) if (r.cells.length !== v.compare.columns.length) throw new Error(`${line.id}: compare row "${r.label}" needs ${v.compare.columns.length} cells`);
        centers.push({ at, value: { kind: "compare", compare: v.compare } });
      } else if (v.clear || v.footage) centers.push({ at, value: null });
      if (v.focus !== undefined) {
        if (v.focus) productOf(v.focus, line.id);
        focus.push({ at, value: v.focus });
      }
    }
  }
  return { media: spans(media), labels: spans(labels), centers: spans(centers), focus: spans(focus) };
})();

const endingFrom = (() => {
  const ending = SCRIPT.scenes.find((s) => s.kind === "ending");
  return ending ? lineStart(ending.lines[0].id) - LEAD : Infinity;
})();

// ---------------------------------------------------------------- helpers

const useCrossfade = (startFrame: number, durationInFrames: number) => {
  const frame = useCurrentFrame();
  const fadeIn = startFrame === 0 ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  const fadeOut = interpolate(frame, [durationInFrames - FADE, durationInFrames], [1, 0], { extrapolateLeft: "clamp" });
  return Math.min(fadeIn, fadeOut);
};

const mediaOf = (key: string): MediaSource => {
  const m = mediaFor(key);
  if (!m) throw new Error(`no media "${key}" in assets/asset-sources.json`);
  return m;
};

const isIllustrative = (m: MediaSource) => m.usageType === "illustrative" || m.provider === "pexels" || m.provider === "ai-generated";

const creditOf = (m: MediaSource): string => {
  const S = N().screen;
  // pattern-05 (menkaku, 2026-12-09 user): no on-screen AI / image notice; it goes in the description only.
  if (S.hideIllustrativeNotice && isIllustrative(m)) return "";
  if (m.onScreenCredit) return m.onScreenCredit;
  if (isIllustrative(m)) return m.mediaType === "video" ? S.illustrative : S.illustrativePhoto;
  return `${S.source}${m.sourceName}${m.creator ? ` / ${m.creator.trim()}` : ""}`;
};

const outline = (w: number, c = "#000") =>
  [`${w}px 0 ${c}`, `-${w}px 0 ${c}`, `0 ${w}px ${c}`, `0 -${w}px ${c}`, `${w}px ${w}px ${c}`, `-${w}px ${w}px ${c}`, `${w}px -${w}px ${c}`, `-${w}px -${w}px ${c}`].join(", ");

// ---------------------------------------------------------------- the picture

/** Footage fills the screen; a photo is shown whole and sharp on a blurred copy of itself. */
const Picture: React.FC<{ mediaKey: string; from: number; startFrame: number; durationInFrames: number }> = ({ mediaKey, from, startFrame, durationInFrames }) => {
  const frame = useCurrentFrame();
  const opacity = useCrossfade(startFrame, durationInFrames);
  const m = mediaOf(mediaKey);
  const S = N().screen;
  const creditText = creditOf(m);
  const credit = !creditText ? null : (
    <div style={{ position: "absolute", right: 36, top: 26, fontFamily: font.body, fontWeight: 700, fontSize: S.creditSize, color: "#FFFFFF", textShadow: outline(2, "rgba(0,0,0,0.8)") }}>
      {creditText}
    </div>
  );
  if (m.mediaType === "video") {
    const still = videoFrameFile(mediaKey, from + frame);
    if (!still) throw new Error(`${mediaKey}: video frames missing — run node scripts/mt.mjs prepare-media --project=${SCRIPT.id}`);
    return (
      <AbsoluteFill style={{ opacity }}>
        <Img src={staticFile(still)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <AbsoluteFill style={{ background: `rgba(0,0,0,${S.dim})` }} />
        {credit}
      </AbsoluteFill>
    );
  }
  const zoom = 1 + frame * 0.00025;
  return (
    <AbsoluteFill style={{ opacity, background: "#000" }}>
      <Img src={staticFile(m.file)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", filter: "blur(36px) brightness(0.42)", transform: "scale(1.15)" }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: S.photoTop, height: S.photoHeight, display: "flex", justifyContent: "center" }}>
        <Img
          src={staticFile(m.file)}
          style={{ height: "100%", maxWidth: 1800, objectFit: "contain", transform: `scale(${zoom})`, transformOrigin: "center 40%", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
        />
      </div>
      {credit}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- the label

const LabelView: React.FC<{ label: Label; startFrame: number; durationInFrames: number }> = ({ label, startFrame, durationInFrames }) => {
  const opacity = useCrossfade(startFrame, durationInFrames);
  const p = usePop(4, 22);
  const L = N().label;
  const move = { opacity: opacity * p, transform: `translateX(${(1 - p) * -30}px)` };
  if (label.kind === "heading" && N().cm) return label.end ? <CmEnd label={label} opacity={opacity} /> : <CmHeading label={label} opacity={opacity} />;
  if (label.kind === "heading") {
    return (
      <div style={{ position: "absolute", left: L.left, top: L.top, ...move }}>
        <div style={{ display: "inline-block", padding: "10px 30px 14px", background: color.accent, fontFamily: font.body, fontWeight: 900, fontSize: L.nameSize, color: "#FFFFFF", lineHeight: 1.2 }}>{label.title}</div>
        {label.sub ? (
          <div style={{ marginTop: 10, display: "inline-block", padding: "6px 22px", background: "rgba(0,0,0,0.72)", fontFamily: font.body, fontWeight: 700, fontSize: L.subSize, color: "#FFFFFF" }}>{label.sub}</div>
        ) : null}
      </div>
    );
  }
  if (label.kind === "product") {
    const p = label.entry;
    const P = T().product;
    const panel = T().panel;
    return (
      <div style={{ position: "absolute", left: P.left, top: P.top, ...move }}>
        <div style={{ display: "flex", alignItems: "stretch", background: panel.fill, border: `2px solid ${panel.edge}`, borderRadius: panel.radius, overflow: "hidden", boxShadow: "0 16px 40px rgba(0,0,0,0.55)" }}>
          <div style={{ width: P.bar, background: p.color }} />
          <div style={{ padding: "18px 34px 22px 26px" }}>
            <div style={{ fontFamily: font.body, fontWeight: 700, fontSize: P.makerSize, color: p.color, letterSpacing: "0.04em" }}>{p.maker}</div>
            <div style={{ fontFamily: font.body, fontWeight: 900, fontSize: P.nameSize, color: "#FFFFFF", lineHeight: 1.15, whiteSpace: "nowrap" }}>{p.name}</div>
            {p.tag ? <div style={{ marginTop: 6, fontFamily: font.body, fontWeight: 700, fontSize: P.tagSize, color: color.inkSoft }}>{p.tag}</div> : null}
          </div>
        </div>
      </div>
    );
  }
  const e = label.entry;
  const s = N().status[e.status];
  return (
    <div style={{ position: "absolute", left: L.left, top: L.top, ...move }}>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "0 20px", background: color.accent, fontFamily: font.body, fontWeight: 900, fontSize: L.subSize, color: "#FFFFFF" }}>{e.date}</div>
        <div style={{ padding: "8px 28px 12px", background: "rgba(0,0,0,0.78)", fontFamily: font.body, fontWeight: 900, fontSize: L.nameSize, color: "#FFFFFF", lineHeight: 1.2 }}>{e.name}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8, padding: "6px 20px", background: "rgba(0,0,0,0.72)", width: "fit-content" }}>
        <span style={{ fontFamily: font.body, fontWeight: 700, fontSize: L.subSize, color: "#FFFFFF" }}>{e.charge}</span>
        <span style={{ fontFamily: font.body, fontWeight: 700, fontSize: L.subSize, color: color.inkSoft }}>→</span>
        <span style={{ fontFamily: font.body, fontWeight: 900, fontSize: L.subSize, color: s.color === "#3E4756" ? "#C9D1DB" : s.color }}>{e.result}</span>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- pattern-04: nav, spec, table

/** The products top-right; the one being talked about is lit in its color. */
const Nav: React.FC<{ focus: string }> = ({ focus }) => {
  const V = T().nav;
  const list = SCRIPT.products ?? [];
  return (
    <div style={{ position: "absolute", right: V.right, top: V.top, display: "flex", gap: V.gap }}>
      {list.map((p) => {
        const on = p.id === focus;
        return (
          <div
            key={p.id}
            style={{
              padding: "8px 18px",
              borderRadius: 999,
              fontFamily: font.body,
              fontWeight: 900,
              fontSize: V.size,
              color: on ? "#06101E" : "rgba(255,255,255,0.72)",
              background: on ? p.color : "rgba(8,14,28,0.72)",
              border: `2px solid ${on ? p.color : "rgba(255,255,255,0.22)"}`,
              boxShadow: on ? `0 0 22px ${p.color}88` : undefined,
              whiteSpace: "nowrap",
            }}
          >
            {p.short ?? p.name}
          </div>
        );
      })}
    </div>
  );
};

const CenterView: React.FC<{ center: Center; startFrame: number; durationInFrames: number }> = ({ center, startFrame, durationInFrames }) => {
  const opacity = useCrossfade(startFrame, durationInFrames);
  const frame = useCurrentFrame();
  const p = usePop(2, 18);
  const X = T();
  const dim = <AbsoluteFill style={{ background: `rgba(2,6,14,${X.overlayDim})` }} />;
  if (center.kind === "spec") {
    const S = X.spec;
    const sp = center.spec;
    const tint = sp.product ? productOf(sp.product, "spec").color : color.accentOnDark;
    return (
      <AbsoluteFill style={{ opacity }}>
        {dim}
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: 170, transform: `scale(${0.92 + 0.08 * p})` }}>
          <div style={{ fontFamily: font.body, fontWeight: 900, fontSize: S.labelSize, color: "#FFFFFF", padding: "6px 26px", borderLeft: `10px solid ${tint}`, background: "rgba(8,14,28,0.7)" }}>{sp.label}</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 18, marginTop: 10 }}>
            <div style={{ fontFamily: font.display, fontWeight: 900, fontSize: S.valueSize, color: tint, lineHeight: 1.05, textShadow: `0 0 40px ${tint}66`, whiteSpace: "nowrap" }}>{sp.value}</div>
            {sp.unit ? <div style={{ fontFamily: font.body, fontWeight: 900, fontSize: S.unitSize, color: "#FFFFFF" }}>{sp.unit}</div> : null}
          </div>
          {sp.note ? <div style={{ marginTop: 8, fontFamily: font.body, fontWeight: 700, fontSize: S.noteSize, color: color.inkSoft }}>{sp.note}</div> : null}
        </AbsoluteFill>
      </AbsoluteFill>
    );
  }
  const C = X.compare;
  const cp = center.compare;
  const cols = cp.columns.map((c) => productOf(c, "compare"));
  const labelW = 300;
  const colW = (C.width - labelW) / cols.length;
  const rowIn = (i: number) => interpolate(frame, [6 + i * 6, 16 + i * 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity }}>
      {dim}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: 190 }}>
        <div style={{ fontFamily: font.body, fontWeight: 900, fontSize: C.titleSize, color: "#FFFFFF", marginBottom: 18, opacity: p }}>{cp.title}</div>
        <div style={{ width: C.width, background: X.panel.fill, border: `2px solid ${X.panel.edge}`, borderRadius: X.panel.radius, overflow: "hidden", boxShadow: "0 20px 60px rgba(0,0,0,0.6)" }}>
          <div style={{ display: "flex", height: C.rowHeight, borderBottom: "2px solid rgba(255,255,255,0.14)" }}>
            <div style={{ width: labelW }} />
            {cols.map((c, i) => (
              <div key={c.id} style={{ width: colW, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, background: cp.highlight === i ? `${c.color}26` : undefined }}>
                <div style={{ width: 16, height: 16, borderRadius: 4, background: c.color }} />
                <div style={{ fontFamily: font.body, fontWeight: 900, fontSize: C.headSize, color: "#FFFFFF", whiteSpace: "nowrap" }}>{c.short ?? c.name}</div>
              </div>
            ))}
          </div>
          {cp.rows.map((r, ri) => (
            <div key={r.label} style={{ display: "flex", height: C.rowHeight, opacity: rowIn(ri), transform: `translateY(${(1 - rowIn(ri)) * 14}px)`, borderBottom: ri < cp.rows.length - 1 ? "1px solid rgba(255,255,255,0.10)" : undefined }}>
              <div style={{ width: labelW, display: "flex", alignItems: "center", paddingLeft: 30, fontFamily: font.body, fontWeight: 700, fontSize: C.labelSize, color: color.inkSoft }}>{r.label}</div>
              {r.cells.map((cell, ci) => (
                <div key={`${ci}`} style={{ width: colW, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font.body, fontWeight: 900, fontSize: C.cellSize, color: "#FFFFFF", whiteSpace: "nowrap", background: cp.highlight === ci ? `${cols[ci].color}1A` : undefined }}>{cell}</div>
              ))}
            </div>
          ))}
        </div>
        {cp.note ? <div style={{ marginTop: 14, fontFamily: font.body, fontWeight: 700, fontSize: C.noteSize, color: color.inkSoft }}>{cp.note}</div> : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- subtitles

/** Width of a row in full-width characters (Latin letters and digits count as about half). */
const rowWidth = (text: string) => [...text].reduce((w, ch) => w + (/[A-Za-z0-9.!?]/.test(ch) ? 0.56 : 1), 0);

/** Places a row may end: after 「、」, or after a particle when a new word starts. */
const CUT_AFTER = /[はがをにでとのもへや]/u;
const WORD_START = /[\p{Script=Han}\p{Script=Katakana}「『（0-9A-Za-z]/u;

/**
 * Per-video subtitle override in the script (2026-11-22, set 02 story-long): `"subtitle": { "rowsPerPage": 1, "maxRowChars": 18 }`
 * shows one row at a time. Without it the pattern's values are used (two rows, pattern maxRowChars) — other videos do not change.
 */
const SUB_SCRIPT = (SCRIPT as unknown as { subtitle?: { rowsPerPage?: number; maxRowChars?: number } }).subtitle ?? {};
const ROWS_PER_PAGE = SUB_SCRIPT.rowsPerPage === 1 ? 1 : 2;
const MAX_ROW_CHARS = SUB_SCRIPT.maxRowChars ?? SUB.maxRowChars;

/** Splits text into rows that fit at the fixed size, cutting at 「、」 first, then after a particle. */
function splitRows(text: string): string[] {
  if (text.includes("\n")) return text.split("\n");
  const max = MAX_ROW_CHARS;
  if (rowWidth(text) <= max) return [text];
  const chars = [...text];
  // the cut nearest the middle whose first part fits; 「、」 is preferred over a particle
  let best = -1;
  let bestScore = Infinity;
  for (let i = 1; i < chars.length - 1; i++) {
    const comma = chars[i - 1] === "、";
    const particle = CUT_AFTER.test(chars[i - 1]) && WORD_START.test(chars[i]);
    if (!comma && !particle) continue;
    const head = chars.slice(0, i).join("");
    if (rowWidth(head) > max) continue;
    const score = Math.abs(rowWidth(head) - rowWidth(text) / 2) + (comma ? 0 : 3);
    if (score < bestScore) [best, bestScore] = [i, score];
  }
  if (best < 0) return [text];
  return [chars.slice(0, best).join(""), ...splitRows(chars.slice(best).join(""))];
}

/** Rough reading length (morae), to share a line's time between its pages. */
const weight = (text: string) => [...text].reduce((w, ch) => w + (/[ゃゅょぁぃぅぇぉャュョァィゥェォ]/u.test(ch) ? 0 : /\p{Script=Han}/u.test(ch) ? 1.8 : /[0-9]/u.test(ch) ? 1.6 : /[、。]/u.test(ch) ? 1.2 : 1), 0);

/**
 * Subtitle pages of at most two rows at one fixed size: a line is split into
 * sentences, each sentence into rows, and the rows are shown two at a time,
 * timed by reading length.
 */
const subtitlePages = captionCues.flatMap((cue) => {
  const sentences = cue.caption.split(/(?<=[。？][」』]?)(?![」』])/u).map((p) => p.trim().replace(/。$/u, "")).filter(Boolean);
  const pages: string[][] = [];
  for (const s of sentences) {
    const rows = splitRows(s);
    for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) pages.push(rows.slice(i, i + ROWS_PER_PAGE));
  }
  // short sentences that fit together on two rows share a page (not when one row per page)
  const merged = pages.reduce<string[][]>((acc, p) => {
    const last = acc[acc.length - 1];
    if (ROWS_PER_PAGE === 2 && last && last.length === 1 && p.length === 1) last.push(p[0]);
    else acc.push([...p]);
    return acc;
  }, []);
  const total = merged.reduce((a, p) => a + weight(p.join("")), 0);
  let at = cue.start;
  return merged.map((rows, i) => {
    const start = at;
    at += ((cue.end - cue.start) * weight(rows.join(""))) / total;
    return { start, until: i === merged.length - 1 ? cue.until : at, rows };
  });
});

const Subtitle: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const cue = subtitlePages.find((c) => t >= c.start && t < c.until);
  if (!cue) return null;
  if (N().cm) return cmHeadingAt(t) ? null : <CmSubtitle rows={cue.rows} start={cue.start} until={cue.until} />;
  const B = N().subtitle;
  // 「、」「。」 are not shown (the user's rule): a comma becomes a space, a period is dropped
  const rows = cue.rows.map((r) => r.replace(/、$/u, "").replace(/、/gu, "　").replace(/。/gu, ""));
  // one fixed size for every subtitle
  const size = SUB.fontSize;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: B.bottom, height: B.height, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end" }}>
      {rows.map((r) => (
        <div
          key={r}
          style={{
            fontFamily: font.body,
            fontWeight: SUB.fontWeight,
            fontSize: size,
            lineHeight: SUB.lineHeight,
            letterSpacing: SUB.letterSpacing,
            color: SUB.color,
            textShadow: `${outline(5)}, 0 6px 16px rgba(0,0,0,0.6)`,
            whiteSpace: "nowrap",
            fontFeatureSettings: '"palt"',
          }}
        >
          {r}
        </div>
      ))}
    </div>
  );
};

const VoiceCredit: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = interpolate(frame / fps, [endingFrom, endingFrom + 0.5], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const line = voiceCreditLine(PATTERN.design.ending.voiceCredit);
  if (p <= 0 || !line) return null;
  return (
    <div style={{ position: "absolute", left: 40, bottom: 20, opacity: p, fontFamily: font.body, fontWeight: 700, fontSize: 22, color: "#FFFFFF", textShadow: outline(2, "rgba(0,0,0,0.8)") }}>
      {line}
    </div>
  );
};

// ---------------------------------------------------------------- pattern-06: CM

const CM = () => N().cm as Cm;
/** The small Latin line over headings and on the end card: the script's "kicker", else the pattern's. */
const KICKER = (SCRIPT as unknown as { kicker?: string }).kicker;

/** True while a centered CM heading or the end card is shown (the subtitle steps aside). */
const cmHeadingAt = (t: number) => timeline.labels.some((s) => s.value?.kind === "heading" && t >= s.from && t < s.to);

/** "{word}" is drawn in gold; a row cut inside braces keeps its half. */
const goldParts = (row: string) => {
  let r = row;
  const open = r.lastIndexOf("{");
  const close = r.lastIndexOf("}");
  if (r.includes("}") && (r.indexOf("{") < 0 || r.indexOf("}") < r.indexOf("{"))) r = `{${r}`;
  if (open > close) r = `${r}}`;
  return r.split(/(\{[^}]*\})/u).filter(Boolean).map((part) => (part.startsWith("{") ? { gold: true, text: part.slice(1, -1) } : { gold: false, text: part }));
};

/** One row of mincho, rising softly out of a blur. */
const CmSubtitle: React.FC<{ rows: string[]; start: number; until: number }> = ({ rows, start, until }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const C = CM();
  const S = C.subtitle;
  const local = frame - start * fps;
  const p = interpolate(local, [0, S.riseFrames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const out = interpolate(frame, [until * fps - 6, until * fps], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const ease = 1 - Math.pow(1 - p, 3);
  const B = N().subtitle;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: B.bottom, height: B.height, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", opacity: ease * out, transform: `translateY(${(1 - ease) * 22}px)`, filter: `blur(${(1 - ease) * S.blur}px)` }}>
      {rows.map((r) => (
        <div key={r} style={{ fontFamily: font.body, fontWeight: S.weight, fontSize: S.size, lineHeight: S.lineHeight, letterSpacing: S.letterSpacing, color: C.ink, textShadow: S.shadow, whiteSpace: "nowrap", fontFeatureSettings: '"palt"' }}>
          {goldParts(r.replace(/、$/u, "").replace(/、/gu, " ").replace(/。/gu, "")).map((part, i) => (
            <span key={i} style={part.gold ? { color: C.gold } : undefined}>{part.text}</span>
          ))}
        </div>
      ))}
    </div>
  );
};

/** A thin rule that draws itself from the middle. */
const Rule: React.FC<{ width: number; color: string; p: number }> = ({ width, color: c, p }) => (
  <div style={{ width: width * p, height: 1.5, background: `linear-gradient(90deg, transparent, ${c}, transparent)` }} />
);

const Lines: React.FC<{ text: string; style: React.CSSProperties }> = ({ text, style }) => (
  <>
    {text.split("\n").map((t) => (
      <div key={t} style={style}>
        {goldParts(t).map((part, i) => (
          <span key={i} style={part.gold ? { color: CM().gold } : undefined}>{part.text}</span>
        ))}
      </div>
    ))}
  </>
);

/** Centered heading over the footage: Latin kicker, a thin rule, big mincho (and a line under it). */
const CmHeading: React.FC<{ label: Extract<Label, { kind: "heading" }>; opacity: number }> = ({ label, opacity }) => {
  const frame = useCurrentFrame();
  const C = CM();
  const H = C.heading;
  const step = (from: number) => {
    const v = interpolate(frame, [from, from + 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    return 1 - Math.pow(1 - v, 3);
  };
  const [k, r, t, s] = [step(0), step(6), step(10), step(18)];
  const kicker = KICKER ?? H.kicker;
  return (
    <AbsoluteFill style={{ opacity, alignItems: "center", justifyContent: "center", background: `rgba(10,8,6,${H.shade})` }}>
      {kicker ? <div style={{ opacity: k, fontFamily: font.body, fontWeight: 500, fontSize: H.kickerSize, letterSpacing: H.kickerSpacing, color: C.gold, marginBottom: 22, paddingLeft: H.kickerSpacing }}>{kicker}</div> : null}
      <Rule width={H.line} color={C.gold} p={r} />
      <div style={{ opacity: t, filter: `blur(${(1 - t) * 8}px)`, transform: `translateY(${(1 - t) * 16}px)`, marginTop: 26, textAlign: "center" }}>
        <Lines text={label.raw ?? label.title} style={{ fontFamily: font.body, fontWeight: 700, fontSize: H.size, letterSpacing: "0.12em", lineHeight: 1.35, color: C.ink, textShadow: "0 2px 18px rgba(0,0,0,0.5)", whiteSpace: "nowrap" }} />
      </div>
      {label.sub ? (
        <div style={{ opacity: s, marginTop: 22, fontFamily: font.body, fontWeight: 500, fontSize: H.subSize, letterSpacing: "0.18em", color: C.ink, textShadow: "0 2px 12px rgba(0,0,0,0.6)" }}>{label.sub}</div>
      ) : null}
    </AbsoluteFill>
  );
};

/** A paw print: four toes and the pad. */
const Paw: React.FC<{ size: number; color: string }> = ({ size, color: c }) => (
  <svg width={size} height={size} viewBox="0 0 100 100">
    <ellipse cx="22" cy="40" rx="10" ry="13" fill={c} transform="rotate(-20 22 40)" />
    <ellipse cx="40" cy="22" rx="10" ry="13" fill={c} transform="rotate(-6 40 22)" />
    <ellipse cx="60" cy="22" rx="10" ry="13" fill={c} transform="rotate(6 60 22)" />
    <ellipse cx="78" cy="40" rx="10" ry="13" fill={c} transform="rotate(20 78 40)" />
    <path d="M50 46 C34 46 22 62 24 74 C26 86 40 86 50 82 C60 86 74 86 76 74 C78 62 66 46 50 46 Z" fill={c} />
  </svg>
);

/** The end card: cream paper, a paw in a thin ring, the name; headline.sub is "above the name\nunder the name". */
const CmEnd: React.FC<{ label: Extract<Label, { kind: "heading" }>; opacity: number }> = ({ label, opacity }) => {
  const frame = useCurrentFrame();
  const E = CM().end;
  const step = (from: number) => {
    const v = interpolate(frame, [from, from + 20], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    return 1 - Math.pow(1 - v, 3);
  };
  const [above, under] = (label.sub ?? "").split("\n");
  const kicker = KICKER ?? E.kicker;
  const [a, b, c, d, e] = [step(0), step(8), step(14), step(22), step(30)];
  return (
    <AbsoluteFill style={{ opacity, alignItems: "center", justifyContent: "center", background: `radial-gradient(ellipse at 50% 45%, #FFFDF8 0%, ${E.paper} 60%, #EADFCB 100%)` }}>
      <div style={{ position: "absolute", inset: 48, border: `1.5px solid ${E.accent}`, opacity: a * 0.7 }} />
      <div style={{ opacity: a, transform: `scale(${0.9 + 0.1 * a})`, width: 128, height: 128, borderRadius: 999, border: `1.5px solid ${E.accent}`, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 30 }}>
        <Paw size={64} color={E.accent} />
      </div>
      {kicker ? <div style={{ opacity: b, fontFamily: font.body, fontWeight: 500, fontSize: E.kickerSize, letterSpacing: "0.45em", paddingLeft: "0.45em", color: E.soft, marginBottom: 18 }}>{kicker}</div> : null}
      {above ? <div style={{ opacity: c, fontFamily: font.body, fontWeight: 500, fontSize: E.subSize, letterSpacing: "0.22em", paddingLeft: "0.22em", color: E.ink }}>{above}</div> : null}
      <div style={{ opacity: d, filter: `blur(${(1 - d) * 8}px)`, marginTop: 6, fontFamily: font.body, fontWeight: 700, fontSize: E.nameSize, letterSpacing: "0.2em", paddingLeft: "0.2em", color: E.ink, lineHeight: 1.25 }}>{label.title}</div>
      <div style={{ marginTop: 26 }}><Rule width={260} color={E.accent} p={e} /></div>
      {under ? <div style={{ opacity: e, marginTop: 24, fontFamily: font.display, fontWeight: 500, fontSize: E.noteSize, letterSpacing: "0.2em", paddingLeft: "0.2em", color: E.soft }}>{under}</div> : null}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- the video

export const NewsVideo: React.FC<{ withAudio: boolean }> = ({ withAudio }) => {
  const { fps } = useVideoConfig();
  const used: Record<string, number> = {};
  const frames = (s: { from: number; to: number }) => [Math.round(s.from * fps), Math.round(s.to * fps)] as const;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {timeline.media.map((s) => {
        const [start, end] = frames(s);
        const from = used[s.value] ?? 0;
        used[s.value] = from + (end - start);
        const duration = end - start + FADE;
        return (
          <Sequence key={`m${s.from}`} from={start} durationInFrames={duration} name={`media ${s.value}`}>
            <Picture mediaKey={s.value} from={from} startFrame={start} durationInFrames={duration} />
          </Sequence>
        );
      })}
      {N().cm ? <AbsoluteFill style={{ background: N().cm!.bottomShade }} /> : null}
      {timeline.centers.map((s) => {
        if (!s.value) return null;
        const [start, end] = frames(s);
        const duration = end - start + FADE;
        return (
          <Sequence key={`c${s.from}`} from={start} durationInFrames={duration} name={`center ${s.value.kind}`} layout="none">
            <CenterView center={s.value} startFrame={start} durationInFrames={duration} />
          </Sequence>
        );
      })}
      {timeline.labels.map((s) => {
        if (!s.value) return null;
        const [start, end] = frames(s);
        const duration = end - start + FADE;
        return (
          <Sequence key={`l${s.from}`} from={start} durationInFrames={duration} name="label" layout="none">
            <LabelView label={s.value} startFrame={start} durationInFrames={duration} />
          </Sequence>
        );
      })}
      {timeline.focus.map((s) => {
        if (!s.value && s.value !== "") return null;
        const [start, end] = frames(s);
        return (
          <Sequence key={`f${s.from}`} from={start} durationInFrames={end - start} name="nav" layout="none">
            <Nav focus={s.value} />
          </Sequence>
        );
      })}
      <Subtitle />
      <VoiceCredit />
      {withAudio ? <Audio src={staticFile(AUDIO_SRC)} /> : null}
    </AbsoluteFill>
  );
};
