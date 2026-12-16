// 人物の絵（絵コンテ用）。見た目はすべて drama.json の characters.<id>.look から描く。
// 同じ人物のカットは必ずこの1つの部品と同じ look で描かれるので、顔・髪型・眼鏡・服装が全カットで一致する。
import React from "react";

export type Expression = "neutral" | "doubt" | "annoyed" | "shock" | "dark";

export type CharacterLook = {
  skin?: string;
  hair?: string;
  /** short-part: 短髪・分け目あり／receding: 短髪・生え際が少し後退 */
  hairStyle?: "short-part" | "receding";
  brow?: string;
  glasses?: boolean;
  glassesColor?: string;
  mole?: boolean;
  wrinkles?: boolean;
  outfit?: { color?: string; dark?: string; tee?: string; strings?: boolean };
};

export type Character = { name?: string; look?: CharacterLook; fixedPrompt?: string };

const DEFAULT_LOOK: Required<Omit<CharacterLook, "outfit">> & { outfit: Required<NonNullable<CharacterLook["outfit"]>> } = {
  skin: "#e8c4a6",
  hair: "#1a1a1f",
  hairStyle: "short-part",
  brow: "#1a1a1f",
  glasses: false,
  glassesColor: "#0d0d0d",
  mole: false,
  wrinkles: false,
  outfit: { color: "#1f2d4d", dark: "#16213a", tee: "#6b6f78", strings: false },
};

export function resolveLook(look?: CharacterLook) {
  return { ...DEFAULT_LOOK, ...(look ?? {}), outfit: { ...DEFAULT_LOOK.outfit, ...(look?.outfit ?? {}) } };
}

/** 胸から上（頭と肩）。800×900 の箱に描く。mouth: 0（閉）〜1（開）。 */
export const Bust: React.FC<{
  look?: CharacterLook;
  expression?: Expression;
  mouth?: number;
  blink?: boolean;
  phoneAtEar?: boolean;
  light?: string;
  box?: { x: number; y: number; w: number; h: number };
  idSuffix?: string;
}> = ({ look, expression = "neutral", mouth = 0, blink = false, phoneAtEar = false, light = "#5fb8ff", box, idSuffix = "" }) => {
  const c = resolveLook(look);
  const brow = {
    neutral: { l: [300, 352, 372, 346], r: [428, 346, 500, 352] },
    doubt: { l: [300, 352, 372, 348], r: [428, 334, 500, 344] },
    annoyed: { l: [300, 344, 372, 356], r: [428, 356, 500, 344] },
    shock: { l: [300, 338, 372, 330], r: [428, 330, 500, 338] },
    dark: { l: [300, 350, 372, 358], r: [428, 358, 500, 350] },
  }[expression];
  const eyeH = blink ? 1 : expression === "shock" ? 13 : expression === "annoyed" || expression === "dark" ? 7 : 10;
  const rimId = `rim-${idSuffix}-${c.hair.replace("#", "")}`;
  const receding = c.hairStyle === "receding";
  return (
    <svg viewBox="0 0 800 900" {...(box ? { x: box.x, y: box.y, width: box.w, height: box.h } : { width: "100%", height: "100%" })}>
      <defs>
        <linearGradient id={rimId} x1="0" x2="1">
          <stop offset="0" stopColor={light} stopOpacity="0.0" />
          <stop offset="1" stopColor={light} stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <path d="M90 900 C110 700 220 640 400 630 C580 640 690 700 710 900 Z" fill={c.outfit.color} />
      <path d="M250 660 C300 720 500 720 550 660 C520 760 280 760 250 660 Z" fill={c.outfit.dark} />
      <path d="M330 690 L400 760 L470 690 Z" fill={c.outfit.tee} />
      {c.outfit.strings && (
        <>
          <path d="M345 700 L335 830" stroke="#f2f2f2" strokeWidth="7" strokeLinecap="round" />
          <path d="M455 700 L465 830" stroke="#f2f2f2" strokeWidth="7" strokeLinecap="round" />
        </>
      )}
      <rect x="352" y="540" width="96" height="120" rx="30" fill={c.skin} />
      <ellipse cx="248" cy="400" rx="24" ry="40" fill={c.skin} />
      <ellipse cx="552" cy="400" rx="24" ry="40" fill={c.skin} />
      <ellipse cx="400" cy="390" rx="150" ry="190" fill={c.skin} />
      <ellipse cx="400" cy="390" rx="150" ry="190" fill={`url(#${rimId})`} />
      {receding ? (
        <path d="M250 370 C238 240 305 200 400 200 C505 200 566 245 552 370 C545 330 533 310 522 302 C470 318 385 322 305 306 C285 322 266 340 250 370 Z" fill={c.hair} />
      ) : (
        <path d="M245 380 C230 230 300 180 400 182 C510 180 575 235 556 380 C548 330 535 300 520 290 C470 320 380 330 300 300 C280 320 262 345 245 380 Z" fill={c.hair} />
      )}
      <path d={receding ? "M455 206 C450 240 442 270 432 305" : "M455 190 C450 230 440 260 430 300"} stroke="#00000055" strokeWidth="4" fill="none" />
      <path d={`M${brow.l[0]} ${brow.l[1]} L${brow.l[2]} ${brow.l[3]}`} stroke={c.brow} strokeWidth="9" strokeLinecap="round" />
      <path d={`M${brow.r[0]} ${brow.r[1]} L${brow.r[2]} ${brow.r[3]}`} stroke={c.brow} strokeWidth="9" strokeLinecap="round" />
      <ellipse cx="337" cy="392" rx="24" ry={eyeH} fill="#1b1b22" />
      <ellipse cx="463" cy="392" rx="24" ry={eyeH} fill="#1b1b22" />
      {c.glasses && (
        <g stroke={c.glassesColor} fill="none">
          <rect x="292" y="360" width="92" height="64" rx="10" strokeWidth="7" />
          <rect x="416" y="360" width="92" height="64" rx="10" strokeWidth="7" />
          <path d="M384 382 L416 382" strokeWidth="7" />
          <path d="M292 380 L256 372" strokeWidth="6" />
          <path d="M508 380 L544 372" strokeWidth="6" />
        </g>
      )}
      {c.mole && <circle cx="476" cy="440" r="5" fill="#5a3b2e" />}
      <path d="M402 410 L392 470 L412 474" stroke="#b98d70" strokeWidth="5" fill="none" strokeLinecap="round" />
      {c.wrinkles && (
        <g stroke="#b98d70" strokeWidth="4" fill="none" strokeLinecap="round" opacity="0.8">
          <path d="M330 300 C380 292 420 292 470 300" />
          <path d="M340 318 C385 312 415 312 460 318" />
          <path d="M352 478 C346 500 350 520 360 535" />
          <path d="M448 478 C454 500 450 520 440 535" />
        </g>
      )}
      {mouth > 0.05 ? (
        <ellipse cx="400" cy="512" rx={23 + mouth * 4} ry={4 + mouth * 14} fill="#5b2a2a" />
      ) : (
        <path d={expression === "shock" ? "M380 512 Q400 506 420 512" : "M376 510 Q400 518 424 510"} stroke="#8a4b45" strokeWidth="6" fill="none" strokeLinecap="round" />
      )}
      {/* 電話は本人の左手（画面の右側）。右手は小物用に空けておく */}
      {phoneAtEar && (
        <g transform="translate(800 0) scale(-1 1)">
          <rect x="190" y="330" width="62" height="130" rx="14" fill="#111317" stroke="#2b2f38" strokeWidth="4" />
          <path d="M170 470 C165 420 190 400 215 410 L250 440 C262 470 250 520 220 540 C190 540 172 510 170 470 Z" fill={c.skin} />
          <path d="M150 560 C140 620 160 700 200 760 L300 760 C280 690 250 620 230 540 Z" fill={c.outfit.color} />
        </g>
      )}
    </svg>
  );
};

/** 机に向かって座る正面の引き（ノートPC・マグ）。 */
export const AtDesk: React.FC<{ look?: CharacterLook; phoneAtEar?: boolean; screenGlow?: string; idSuffix?: string }> = ({ look, phoneAtEar = false, screenGlow = "#7fc4ff", idSuffix = "desk" }) => (
  <svg viewBox="0 0 900 700" width="100%" height="100%">
    <Bust look={look} phoneAtEar={phoneAtEar} light={screenGlow} box={{ x: 200, y: 0, w: 500, h: 560 }} idSuffix={idSuffix} />
    <rect x="0" y="500" width="900" height="200" fill="#2a1f1a" />
    <rect x="0" y="500" width="900" height="14" fill="#3a2c24" />
    <path d="M300 500 L340 360 L560 360 L600 500 Z" fill="#9aa3ad" />
    <ellipse cx="450" cy="430" rx="22" ry="22" fill="#c9d1d9" opacity="0.6" />
    <rect x="190" y="440" width="64" height="70" rx="8" fill="#f4f4f2" />
    <path d="M254 456 C284 456 284 494 254 494" stroke="#f4f4f2" strokeWidth="10" fill="none" />
  </svg>
);
