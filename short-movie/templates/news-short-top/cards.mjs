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
// {…} in a caption marks words shown in the accent color (2026-12-07 user: 字幕の色も全部同じじゃなくてもいい); the braces take no width.
const ems = (t) => [...t].reduce((w, ch) => w + (/[{}]/.test(ch) ? 0 : /[\x20-\x7e]/.test(ch) ? 0.6 : 1), 0);
const PARTICLE = /[でにはがをのともてへやばだ]/u;
export function breakCaption(raw) {
  const clean = (t) => t.replace(/[、。]/g, "");
  if (raw.includes("\n")) return raw.split("\n").map(clean).join("\n");
  // an item number starts its own line (「2つ目、願いが叶ったら」→ 2 lines)
  const ord = raw.match(/^(\{?\d+つ[目め]\}?)、(.+)$/u);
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
    const head = chars.slice(0, i).join("");
    if ((head.match(/{/g) ?? []).length !== (head.match(/}/g) ?? []).length) continue; // never break inside {…}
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
// A caption changes where the voice pauses (2026-12-07 user: 音声が途切れる部分で字幕分けろ).
// A card whose text has a 、 inside is shown as one caption per part, one after the other.
// Kept together (2 lines at once): an item number「2つ目、願いが叶ったら」, and a part shorter
// than 3 characters (「でも、」 would only flash). When the card has its own caption, it is split
// only if it has the same number of 、 as the text.
const ORDINAL = /^\{?(\d+つ[目め]|ひとつめ|ふたつめ|みっつめ|よっつめ|いつつめ|むっつめ|ななつめ|やっつめ|ここのつめ)\}?、/u;
const splitAtComma = (t) => t.match(/[^、]+(?:、+|$)/gu) ?? [t];
function speechCards(sentence) {
  const out = [];
  for (const c of sentence.cards) {
    const parts = splitAtComma(c.text).filter((p) => p.trim());
    const caps = c.caption != null ? splitAtComma(c.caption).filter((p) => p.trim()) : null;
    const ok =
      parts.length > 1 &&
      !ORDINAL.test(c.text) && !(c.caption != null && ORDINAL.test(c.caption)) &&
      parts.every((p) => [...p.replace(/[、。？！?!]/gu, "")].length >= 3) &&
      (caps == null || caps.length === parts.length);
    if (!ok) { out.push(c); continue; }
    parts.forEach((p, i) => out.push({ ...(i === 0 ? c : {}), ...(c.style ? { style: c.style } : {}), text: p, ...(caps ? { caption: caps[i] } : { caption: undefined }), ...(i === 0 ? {} : { image: undefined }) }));
  }
  return out.map((c) => { const o = { ...c }; if (o.caption === undefined) delete o.caption; if (o.image === undefined) delete o.image; return o; });
}

export function narrationPlan(script) {
  const reading = readingOf(script);
  const last = script.sentences.length - 1;
  return script.sentences.map((sentence, si) => {
    const texts = speechCards(sentence).map((c) => c.text);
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
    const list = speechCards(sentence);
    const starts = list.map((_, i) => (i === 0 ? 0 : m.moraStarts[Math.min(firstMora[i], m.moraStarts.length - 1)] * scale));
    // SBV2 does not pause where VOICEVOX's estimate says: move each change to the real pause
    // nearest to the estimate (within 0.7 s), just before the voice starts again
    if (script.voice?.engine === "sbv2" && Array.isArray(m.pauses)) {
      const est = [...starts];
      const snapped = new Array(starts.length).fill(false);
      snapped[0] = true;
      const used = new Set();
      let prev = 0;
      for (let i = 1; i < starts.length; i++) {
        let best = -1, bestD = Infinity;
        m.pauses.forEach((p, k) => {
          if (used.has(k) || p.end - 0.05 <= prev + 0.3) return;
          const d = Math.abs((p.start + p.end) / 2 - est[i]);
          if (d <= 0.7 && d < bestD) (best = k), (bestD = d);
        });
        if (best >= 0) { used.add(best); starts[i] = m.pauses[best].end - 0.05; snapped[i] = true; prev = starts[i]; }
      }
      // a change with no pause (the voice runs on): place it between the real changes around it,
      // in proportion to the estimate
      for (let i = 1; i < starts.length; i++) {
        if (snapped[i]) continue;
        let a = i - 1; while (!snapped[a]) a--;
        let b = i + 1; while (b < starts.length && !snapped[b]) b++;
        const [ea, ra] = [est[a], starts[a]];
        const [eb, rb] = b < starts.length ? [est[b], starts[b]] : [m.seconds, m.seconds];
        starts[i] = eb > ea ? ra + ((est[i] - ea) / (eb - ea)) * (rb - ra) : starts[i];
      }
    }
    list.forEach((c, i) => cards.push({ sentence: si, text: caption(c), image: c.image, ...(c.style ? { style: c.style } : {}), start: clock + starts[i] }));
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
