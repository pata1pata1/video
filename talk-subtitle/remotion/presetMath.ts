// Pixel values a subtitle preset resolves to for a frame size. Plain .ts (no JSX)
// so that Node scripts can import it too (reports print these numbers).

export type SubtitlePreset = {
  font: { family: string; weight: number; sizeRatio: number; lineHeight: number; letterSpacingEm: number };
  color: string;
  stroke: { enabled: boolean; color: string; widthRatio: number; opacity: number };
  background: { enabled: boolean; color: string; opacity: number; paddingEm: [number, number]; radiusEm: number };
  shadow: { enabled: boolean; color: string; blurEm: number; opacity: number };
  position: { anchor: "bottom" | "top"; marginRatio: number; maxWidthRatio: number; align: "center" | "left" };
  /**
   * A full-width band at the bottom of the picture (2026-11-29, v1127), drawn for the whole video
   * (not only while a subtitle is on screen). heightRatio: of the short side. When enabled, a
   * bottom-anchored subtitle is centred in the band (position.marginRatio is not used).
   */
  band?: { enabled: boolean; color: string; opacity: number; heightRatio: number };
};

export function resolvePreset(p: SubtitlePreset, width: number, height: number) {
  const short = Math.min(width, height);
  const fontSize = short * p.font.sizeRatio;
  const lineHeightPx = fontSize * p.font.lineHeight;
  const bandHeight = p.band?.enabled ? Math.round(short * p.band.heightRatio) : 0;
  return {
    short,
    fontSize,
    strokeWidth: p.stroke.enabled ? fontSize * p.stroke.widthRatio : 0,
    margin: bandHeight && p.position.anchor === "bottom" ? Math.max(0, (bandHeight - lineHeightPx) / 2) : short * p.position.marginRatio,
    bandHeight,
    maxWidth: width * p.position.maxWidthRatio,
    lineHeightPx,
  };
}

/** ffmpeg filter drawing the preset's band (null = no band). */
export function bandFilter(p: SubtitlePreset, width: number, height: number): string | null {
  const h = resolvePreset(p, width, height).bandHeight;
  if (!h || !p.band) return null;
  return `drawbox=x=0:y=ih-${h}:w=iw:h=${h}:color=${p.band.color}@${p.band.opacity}:t=fill`;
}
