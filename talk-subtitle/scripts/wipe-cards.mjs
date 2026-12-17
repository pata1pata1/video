// ワイプ型（セット06 横長の撮影版、2026-12-17）の背景カード：HTML → Chrome の screenshot → PNG（1280×720）。
// 右下（ワイプ）と下の帯（字幕）を空け、左上に情報を置く。使い方：node scripts/wipe-cards.mjs <cards.json> <outDir>
// cards.json = { "size": [1280,720], "cards": [{ key, label?, title?, lines?: [..], num?, timeline?: [[when, what]..], vs?: [[who, said],[who, said]], silhouette?: {name, note}, bg?: "<画像の絶対パス>" }] }
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
const [specFile, outDir] = process.argv.slice(2);
if (!specFile || !outDir) { console.error("usage: node scripts/wipe-cards.mjs <cards.json> <outDir>"); process.exit(1); }
const CHROME = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROF = fs.mkdtempSync(path.join(os.tmpdir(), "wipe-cards-"));
const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
const [W, H] = spec.size ?? [1280, 720];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");
fs.mkdirSync(outDir, { recursive: true });
const OUT = path.resolve(outDir);
const sil = `<svg viewBox="0 0 200 240" width="230" height="276"><circle cx="100" cy="72" r="52" fill="#2a2f3a"/><path d="M10 240 C 14 150, 60 128, 100 128 C 140 128, 186 150, 190 240 Z" fill="#2a2f3a"/><text x="100" y="92" font-size="64" font-weight="900" text-anchor="middle" fill="#596273">?</text></svg>`;
for (const c of spec.cards) {
  const bg = c.bg ? `background:url('file:///${c.bg.replace(/\\/g, "/")}') center/cover no-repeat;` : "background:radial-gradient(ellipse at 30% 30%,#1d2433 0%,#0b0e14 70%);";
  let body = "";
  if (c.label) body += `<div class="label">${esc(c.label)}</div>`;
  if (c.title) body += `<div class="title">${esc(c.title)}</div>`;
  if (c.num) body += `<div class="num">${esc(c.num)}</div>`;
  for (const l of c.lines ?? []) body += `<div class="line">${esc(l)}</div>`;
  if (c.timeline) body += `<div class="tl">${c.timeline.map(([w, t], i) => `<div class="tr${i === c.timeline.length - 1 ? " last" : ""}"><span class="when">${esc(w)}</span><span class="what">${esc(t)}</span></div>`).join("")}</div>`;
  if (c.vs) body += `<div class="vs">${c.vs.map(([who, said], i) => `<div class="v v${i}"><div class="who">${esc(who)}</div><div class="said">${esc(said)}</div></div>`).join("")}</div>`;
  if (c.tiles) body += `<div class="tiles">${c.tiles.map((t) => `<div class="tile">${esc(t)}</div>`).join("")}</div>`;
  if (c.silhouette) body += `<div class="sil">${sil}<div><div class="sname">${esc(c.silhouette.name)}</div><div class="snote">${esc(c.silhouette.note)}</div></div></div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;font-family:"Yu Gothic UI","Meiryo","Hiragino Sans",sans-serif}
.bg{position:absolute;inset:0;${bg}}
.dim{position:absolute;inset:0;background:${c.bg ? "linear-gradient(90deg,rgba(5,7,12,.86) 0%,rgba(5,7,12,.62) 55%,rgba(5,7,12,.25) 100%)" : "none"}}
.card{position:absolute;left:44px;top:40px;width:${c.wide ? 1190 : 680}px;max-height:560px;color:#fff}
.label{display:inline-block;background:#c8102e;color:#fff;font-weight:900;font-size:36px;padding:6px 24px;margin-bottom:20px}
.title{font-weight:900;font-size:${c.titleSize ?? 64}px;line-height:1.25;text-shadow:0 3px 0 #000}
.num{font-weight:900;font-size:${c.numSize ?? 150}px;line-height:1.05;color:#ffd400;text-shadow:0 5px 0 #000;margin-top:8px}
.line{font-weight:800;font-size:42px;line-height:1.4;margin-top:14px;color:#e8ecf3}
.tl{margin-top:8px;border-left:6px solid #c8102e;padding-left:22px}
.tr{margin:12px 0;font-size:38px;font-weight:800;line-height:1.3}.tr .when{display:inline-block;min-width:240px;color:#ffd400}.tr.last .what{color:#ff5a5a}
.vs{display:flex;gap:22px;margin-top:16px}.v{flex:1;padding:18px 20px;border-radius:10px}.v0{background:rgba(40,120,200,.35);border:3px solid #4aa3ff}.v1{background:rgba(200,16,46,.3);border:3px solid #ff4a5f}
.who{font-size:34px;font-weight:800;color:#dfe6f0}.said{font-size:56px;font-weight:900;line-height:1.25;margin-top:8px}
.tiles{display:flex;gap:18px;margin-top:22px}.tile{background:#fff;color:#111;font-size:62px;font-weight:900;padding:18px 26px;border-radius:8px;border-bottom:8px solid #c8102e}
.sil{display:flex;align-items:center;gap:26px;margin-top:14px}.sname{font-size:62px;font-weight:900;line-height:1.2}.snote{font-size:36px;font-weight:800;color:#cfd6e0;margin-top:10px;line-height:1.35}
.src{position:absolute;left:44px;bottom:112px;font-size:20px;color:#b8c0cc}
</style></head><body><div class="bg"></div><div class="dim"></div><div class="card">${body}</div>${c.source ? `<div class="src">${esc(c.source)}</div>` : ""}</body></html>`;
  const hf = path.join(OUT, c.key + ".html");
  fs.writeFileSync(hf, html);
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--force-device-scale-factor=1", `--user-data-dir=${PROF}`, "--no-first-run", `--screenshot=${path.join(OUT, c.key + ".png")}`, `--window-size=${W},${H}`, "file:///" + hf.replace(/\\/g, "/")], { stdio: "ignore" });
  console.log("png", c.key);
}
