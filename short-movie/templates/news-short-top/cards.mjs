// How this template times its captions (short-movie's own rule, not the engine's).
//
// Each sentence is synthesized whole (natural intonation). Card boundaries inside a
// sentence come from VOICEVOX's own mora lengths: the mora count of the text up to the
// boundary is looked up in the whole sentence's audio_query, and the raw mora times are
// scaled to the real length of the synthesized sentence.
//
// The engine (remotion src/video-types/short-movie/cli.mjs, core/speech) synthesizes what
// narrationPlan() asks for and hands back the mora data; cardTimeline() turns it into
// audio/timeline.json ({ duration, cards }), which src/Short.tsx draws.

const readingOf = (script) => {
  const rules = Object.entries(script.pronunciation ?? {}).sort((a, b) => b[0].length - a[0].length);
  return (text) => {
    let s = text;
    for (const [from, to] of rules) s = s.split(from).join(to);
    return s.replace(/[「」『』]/g, "");
  };
};
// subtitles never show 、 or 。 (? and ! stay)
// A line holds at most 10 characters (2026-12-07 user: 横に10文字が限界). A longer caption is
// split into 2 lines where a person would break it: after a particle or a 、, choosing the
// most even split (an item number「2つ目」always gets its own line) (「スマホで無料で／使えるように」). A line break written in
// the script ("\n") is kept as is.
export const CAPTION_LINE_MAX = 10;
const ems = (t) => [...t].reduce((w, ch) => w + (/[\x20-\x7e]/.test(ch) ? 0.6 : 1), 0);
const PARTICLE = /[でにはがをのともてへやばだ]/u;
export function breakCaption(raw) {
  const clean = (t) => t.replace(/[、。]/g, "");
  if (raw.includes("\n")) return raw.split("\n").map(clean).join("\n");
  // an item number starts its own line (「2つ目、願いが叶ったら」→ 2 lines)
  const ord = raw.match(/^(\d+つ[目め])、(.+)$/u);
  if (ord) return clean(ord[1]) + "\n" + clean(ord[2]);
  if (ems(clean(raw)) <= CAPTION_LINE_MAX) return clean(raw);
  const chars = [...raw];
  let best = null;
  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1], next = chars[i];
    const comma = prev === "、";
    if (!comma && !PARTICLE.test(prev)) continue;
    if (/[ぁぃぅぇぉっゃゅょゎー、。？！?!]/u.test(next)) continue;
    if (/[\x20-\x7e]/.test(prev) && /[\x20-\x7e]/.test(next)) continue;
    const a = clean(chars.slice(0, i).join("")), b = clean(chars.slice(i).join(""));
    if (!a || !b) continue;
    const worst = Math.max(ems(a), ems(b));
    const score = worst + (worst > CAPTION_LINE_MAX ? 100 : 0) - (comma ? 1.5 : 0);
    if (!best || score < best.score) best = { score, text: a + "\n" + b };
  }
  return best ? best.text : clean(raw);
}
const caption = (card) => breakCaption(card.caption ?? card.text);

/**
 * What to synthesize: per sentence the reading of the whole sentence, the readings of the
 * text up to each card boundary (only their mora counts are used), and the silence after it.
 */
export function narrationPlan(script) {
  const reading = readingOf(script);
  const last = script.sentences.length - 1;
  return script.sentences.map((sentence, si) => {
    const texts = sentence.cards.map((c) => c.text);
    return {
      text: reading(texts.join("")),
      boundaries: texts.slice(0, -1).map((_, i) => reading(texts.slice(0, i + 1).join(""))),
      gapAfter: si < last ? script.sentenceGap : 0,
    };
  });
}

/**
 * measured[i] for sentence i: { seconds, moraStarts, rawTotal, boundaryMoras, gapSeconds }
 * (seconds = real length, moraStarts / rawTotal = unscaled audio_query times,
 * boundaryMoras = mora count of each boundary text, gapSeconds = silence actually added).
 */
export function cardTimeline(script, measured) {
  let clock = 0;
  const cards = [];
  script.sentences.forEach((sentence, si) => {
    const m = measured[si];
    const scale = m.seconds / m.rawTotal;
    const firstMora = [0, ...m.boundaryMoras];
    sentence.cards.forEach((c, i) => {
      const start = i === 0 ? 0 : m.moraStarts[Math.min(firstMora[i], m.moraStarts.length - 1)] * scale;
      cards.push({ sentence: si, text: caption(c), image: c.image, start: clock + start });
    });
    clock += m.seconds;
    if (m.gapSeconds > 0) clock += m.gapSeconds;
  });
  // a card lasts until the next one starts; the last one until the end of the audio
  cards.forEach((c, i) => (c.end = i + 1 < cards.length ? cards[i + 1].start : clock));
  // carry the current image forward
  let img;
  for (const c of cards) c.image = img = c.image ?? img;
  return { duration: clock, cards };
}
