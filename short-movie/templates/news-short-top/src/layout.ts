// ニュースショート動画（上部字幕固定型）の標準レイアウト。STYLE.md「ニュースショート動画」と同じ値。
// 画像（1080x1920）はこの枠どおりに作る。値を変えるときは STYLE.md も直す。

export const WIDTH = 1080;
export const HEIGHT = 1920;

/** 字幕専用帯。画像側はこの範囲に見出し・顔・重要情報を置かない（暗め・シンプルな背景）。 */
export const CAPTION_BAND = { top: 60, bottom: 300 };

/** 字幕の中心。全カット共通・画像ごとに変えない。 */
export const CAPTION_CENTER = { x: 540, y: 175 };
export const CAPTION_MAX_LINES = 2;
export const CAPTION_MAX_FONT = 72;
/** 1行の最大幅（縁取りの分を残す）。長い行は文字を小さくして収める。 */
export const CAPTION_MAX_WIDTH = 900;

/**
 * ズーム・パンを掛ける範囲（字幕帯より下の画像パネルの内側）。字幕帯とパネルの外枠は動かさない。
 * gmo-20261028 の画像に合わせた値。画像の枠が違えば案件の script.json の "panel" で上書きする。
 */
export const PANEL = { left: 110, top: 344, width: 860, height: 1512 };

/** ズームの上限。これ以上は画像内の文字が切れやすい。 */
export const MAX_ZOOM = 1.04;

/**
 * 映像パネル型（script.json に "clips" があるとき）：画像の代わりに素材動画を流す。
 * 完成画像の枠（字幕枠・画像パネル）をコードで描く。STYLE.md の画像枠と同じ値（ai-live-20261029）。
 */
export const VIDEO_BAND_BOX = { left: 44, top: 45, width: 992, height: 250 };
export const VIDEO_PANEL = { left: 107, top: 330, width: 866, height: 1545 };

/**
 * 全画面型（script.json "frame": "full"、2026-12-02 ユーザー承認）：写真・映像を画面いっぱいに出し、字幕は画の上に直接重ねる。
 * 字幕帯・パネルの枠は描かない。字幕が読めるよう画面の上だけを暗くする（TOP_SHADE）。画像のカードは写真を全面に置いた
 * 1080x1920 で作り、見出しは中ほど〜下1/3（y 700〜1600）。1650px より下は YouTube のタイトルが重なるので何も置かない。
 */
export const FULL_FRAME = { left: 0, top: 0, width: WIDTH, height: HEIGHT };
export const TOP_SHADE = { height: 440, from: 0.6 };

/**
 * 字幕を画面の中ほどに大きく出す（script.json "caption": "center"、2026-12-03 ユーザー指示「字幕をもっと目立つ位置に」、セット01・02）。
 * 全画面型と組み合わせる。カードの見出し（y 1170〜1400）・番号（y 250〜650）と重ならない高さ。上の暗いグラデーションの代わりに字幕の後ろを薄く暗くする。
 */
/**
 * 全画面型の上の字幕（"caption" を書かないとき）の高さ（2026-12-05 ユーザー指示「字幕の位置が高すぎると見にくい。スマホだとカメラの部分にかぶる。人間が自然に見れる位置に」）。
 * 画面の上 1/4 にはスマホのカメラ・時計・Shorts の検索とメニューのアイコンが重なるので、字幕の中心は y 540（画面の上から約28%）。
 * 番号・数字の画（y 250〜650）を入れるカードでは "caption": "center" か、番号の位置をずらす。後ろは y 330〜760 を薄く暗くする。
 */
export const CAPTION_CENTER_FULL = { x: 540, y: 540 };
export const FULL_SHADE = { top: 300, height: 500, from: 0.42 };

export const CAPTION_CENTER_MID = { x: 540, y: 930 };
export const CAPTION_MID_MAX_FONT = 104;
export const CAPTION_MID_MAX_WIDTH = 980;
export const MID_SHADE = { top: 760, height: 340, from: 0.38 };
