# ニュースショート動画（上部字幕固定型）テンプレート

ニュース系ショート（事件・炎上・時事・話題解説）の標準。AI音声ナレーション＋画像、字幕は画面上部の専用帯に固定。
見た目のルールは `../../STYLE.md`「ニュースショート動画（上部字幕固定型）」、値は `src/layout.ts`。
最初の動画：gmo-20261028（GMO個人情報流出事件、2026-10-28。アップロード後に削除済み）。

## 画像の作り方（画像制作の時点で守る）
1080x1920 の縦画像を、上から次の3段で作る。全画像で帯の高さ・位置・余白をそろえる。
```
┌──────────────┐ 0
│   字幕専用帯     │  60〜300px：暗め・シンプル。見出し・顔・主役・重要情報を置かない
├──────────────┤ 約330
│ ┌──────────┐ │
│ │ 画像内見出し │ │  中段：見出しは字幕帯の下から
│ │ メインビジュアル│ │  下段：写真・図・補足
│ └──────────┘ │  下端付近（YouTubeのタイトル等が重なる）には重要情報を置かない
└──────────────┘ 1920
```
- 画像パネル（字幕帯の下の枠）の内側がズームする範囲。パネルの端から 20px 以内に文字を置かない（ズーム 1.04倍で切れる）
- パネルの位置が gmo-20261028 と違うときは、`<id>/input/script.json` に `"panel": {"left":…, "top":…, "width":…, "height":…}` を書く

## 映像パネル型（素材が動画のとき）
画像の代わりに素材動画をパネルの中で流す（最初の動画：ai-live-20261029、AIライブ配信の現場、2026-10-29）。
`<id>/input/script.json` に `clips` を書くとこの形になり、字幕枠・パネルの枠・下の説明文（`footer`）はコードで描く（値は `src/layout.ts` の `VIDEO_*`）。

声などのクレジット：`"endCredit": "VOICEVOX:ずんだもん"` を書くと、最後の4秒に画面の下に小さく出る（全画面・枠のどちらも。書かなければ何も出ない。2026-12-12、セット06）。
- 素材は H.264 に変換して `<id>/assets/video/` に置く（HEVC はそのままでは再生できない。元の音は消す）：
  `ffmpeg -i 素材.mp4 -an -c:v libx264 -crf 14 -pix_fmt yuv420p -g 30 <id>/assets/video/source.mp4`
- `"video": {"src": "source.mp4", "width": 素材の幅, "height": 素材の高さ}`（パネルの高さに合わせて拡大し、左右を切る）
- 札の `"image"` には `clips` の名前を書く。`clips` の1つ＝1場面：
  - `{"from": 7.2, "to": 8.9, "x": 50}` … 素材の 7.2〜8.9 秒を場面の長さに合わせて再生（スロー／早送りは自動）。`x` は左右の切り位置（%）
  - `{"still": "live-386.jpg", "zoom": [1.0, 1.7], "origin": [60, 26]}` … 止め画（`<id>/assets/video/`）を `origin`（素材の横・縦 %）に向かってズーム。数字などを見せるとき
  - `zoom` を書かなければ 1.00〜1.04倍のゆっくりズーム
- 素材より台本が長いときは、スロー（0.4倍くらいまで）と同じ区間の使い回しで合わせる。ピンぼけ・カメラ移動中の区間は避ける

## フリー映像の札（Pexels、2026-11-22〜）
画像の札の間に、Pexels の縦型のフリー映像（・写真）を挟める。字幕帯・パネルの位置は映像パネル型と同じで、帯と枠はテンプレートが描き、映像はパネルいっぱいに流れる（ゆっくりズーム）。検索・取得・出典の記録は共通remotionの `core/assets/stockMedia.mjs`（movie-trivia の `pexels` と同じ部品）。
1. `<id>/input/script.json` に探すものを書く：`"footage": { "night-city": { "query": "tokyo night street" } }`（キーは英小文字・数字・ハイフン。検索語は英語が当たりやすい）。`"start": 2.5` で映像の頭を飛ばせる
2. 取得：
   - 自動：`node scripts/sm.mjs footage auto --project=<id>`（まだ映像のないキーごとに縦型・1080px以上・6秒以上の最上位の結果を取得。`--key=`・`--query=`・`--min-duration=`・`--force`）
   - 選ぶ：`footage candidates --project=<id> [--key=] [--kind=video|photo]` で候補の一覧（`<id>/intermediate/candidates/<key>-<kind>.png`）→ `footage pick --project=<id> --key=<key> --video=<id>|--photo=<id> [--force]`
   - 映像は `<id>/assets/video/<key>.mp4`、写真は `<id>/assets/images/<key>.jpg`、出典は `<id>/assets/asset-sources.json`（`rightsStatus: "unknown"`。人が Pexels のページで確かめる）
3. **auto の後は必ず候補の一覧（contact sheet）を見る**。Pexels は関係の薄い語でも何かを返すので、自動の選択は中身を保証しない。違えば `pick --force` で替える
4. 札の `"image"` に `"<key>.mp4"`（写真は `"<key>.jpg"`）を書く。場面より映像が短いときは自動でスロー（0.5倍まで）。それより長い場面は映像を替えるか場面を分ける
5. content-ops の依頼の動画は `input/visuals.json` にも登録する（事件以外は `category: "footage"`、事件は安全な種類〈`city-street`・`night-city`・`police-generic`〉に `motion: true`）。人物の顔が分かる映像・刃物・事件現場と特定できる映像は使わない
- APIキーは環境変数 `PEXELS_API_KEY` か、共通remotionの `remotion/.env`（Git 管理外。movie-trivia と共通で、PC ごとに1回設定すればよい。2026-11-22）。`short-movie/.env` は古い置き場所として読むだけ
- 取得した映像・写真・出典はその動画専用（`usageScope: "video"`）。公開後の `video:cleanup` で動画フォルダごと消える

## 新しい動画の作り方（共通remotion、2026-11-03〜。コマンドはすべて short-movie で実行）
このフォルダ（アプリ）はコピーしない。動画ごとのフォルダ `short-movie/<id>/` にはデータだけを置く。Remotion・VOICEVOX・ffmpeg の処理は共通remotion（`../../../remotion`）を `scripts/sm.mjs` → `scripts/lib/engine.mjs` から使う。`node_modules` は作らない
1. 作成：`node scripts/sm.mjs new --project=<id>` → `<id>/project.json`・`<id>/input/script.json`（`script.example.json` から）・`<id>/assets/images/`
2. 画像を `<id>/assets/images/` に置く（ファイル名は自由。`01.png` など）
3. `<id>/input/script.json` に台本を書く：文ごとに `cards`（テロップ1枚＝1フレーズ）、画像を替える札に `"image"`、
   読み替えは `pronunciation`、2行にしたいテロップは `"caption"` に `\n` で改行（「、」「。」は自動で消える）
4. VOICEVOX を起動 → `node scripts/sm.mjs narration --project=<id> --dry-run`（読みの確認）→ `--dry-run` なしで生成（`<id>/audio/` に narration.wav・timeline.json・narration.srt。文ごとにキャッシュ）
5. 代表コマの確認：`node scripts/sm.mjs render --project=<id> --still=<png> --frame=N [--frame=M …]`（画像ごとに最大ズームのコマと2行テロップのコマ）
6. 書き出し：`node scripts/sm.mjs render --project=<id>`（無音の連番JPEG → `<id>/intermediate/frames/`。作り直しは `--force`）
   → `node scripts/sm.mjs encode --project=<id>`（`<id>/output/<id>.mp4`、声のみ・-14 LUFS 目標。作り直しは `--force`）。共通remotionの `npm run video:render -- --type=short-movie --project=<id>` でも同じ（連番→MP4）
   - Windows では `FFPROBE_PATH` が必要（共通remotionの CLAUDE.md）。ffmpeg は `template.json` の `"ffmpeg": "system"` で PATH の ffmpeg を使う（旧 encode.sh と同じ出力にするため）
   - Studio は使えない（このフォルダに Remotion が無い）。確認は手順5の静止画で行う
7. 確認：全場面のコマを抜き出して字幕位置・文字切れを見る／faster-whisper で字幕と声のズレを測る／尺・音量
8. 公開・再生確認の後：共通remotionの `video:mark-completed` → `video:mark-published` → `video:cleanup -- --type=short-movie --project=<id>`（`../../CLAUDE.md` の「完成後のファイル管理」）

旧方式（このフォルダを `productions/<id>/` にコピーして作る）は2026-11-03に廃止し、テンプレートの旧スクリプトは削除した。制作中の `productions/robot-ai-20261030` だけが旧方式のまま（自分のコピーと movie-trivia の `node_modules` へのジャンクションを使う）

## ファイル
```
src/layout.ts        字幕帯・字幕中心・パネル・ズーム上限（標準値）
src/Short.tsx        画像（パネル内だけズーム・クロスフェード）／映像パネル型（clips）＋テロップ（上部固定・最大2行・ポップイン）。
                     動画の script.json と timeline.json は props で受け取る（動画ごとにコピーしない）
src/Root.tsx         Composition "Short"（1080x1920・30fps。長さは timeline から）
cards.mjs            テロップの時刻の決め方：文を丸ごと合成し、札の境目までの読みのモーラ数から開始時刻を決める
                     （モーラの長さ・数は共通remotionの core/speech が出し、使い方はここで決める）
template.json        連番（JPEG 95）・書き出し（x264 slow CRF18 high・AAC 192k 48kHz）・音量（-14 LUFS／TP -1.5／LRA 11、linear）・声のみ・ffmpeg（PATH）
tsconfig.engine.json 型チェック（共通remotionの tsc と型だけ）：node ../../../../remotion/node_modules/typescript/bin/tsc -p tsconfig.engine.json
script.example.json  台本の雛形（sm.mjs new がコピーする）
```
このフォルダは共通テンプレート。案件のファイルを置かない・案件の都合で直さない（直すときは STYLE.md と合わせる）。
