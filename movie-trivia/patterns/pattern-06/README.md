# pattern-06：CM（横長・やわらかい映像＋明朝の上品な文字）

2026-12-14 作成。アニマルコミュニケーションのCM（short-movie の縦型サンプル `animal-talk-cm15/30-20261214`）を横長にするために Claude が設計（ユーザー指示「横長で」「文字のデザインをおしゃれに」「声は最近使ってる新しいやつから」）。

## 画面

- 描画は pattern-02 と同じ `src/news.tsx`。`design.news.cm` があると CM の見た目になる（ほかの pattern は変わらない）
- 映像は画面いっぱい（暗くしない）。下だけやわらかいグラデーションで暗くする
- 字幕：明朝（Zen Old Mincho 700）・白・字間を広く・細い影（黒の縁取りはしない）。ぼかしから浮かび上がって出る。1ページ1行（台本の `subtitle.rowsPerPage: 1`）。`caption` の `{語}` は金色
- 見出し：`visual.headline`（opening の文）→ 画面中央に英字の小見出し（台本の `kicker`）・金の細い線・大きな明朝・`sub`。見出しが出ている間、字幕は出さない
- エンドカード：ending の文の `visual.headline` → クリーム色の紙・肉球のマーク・`kicker`・`sub` の1行目（名前の上）・`title`（名前）・金の線・`sub` の2行目（名前の下）
- 出典・「※映像はイメージです」は画面に出さない（説明文・納品メモに書く）

## 台本

`script-template.json`。`kicker`（英字の小見出し）・`subtitle`・`voice`（Style-Bert-VITS2）・必要なら `timing`（尺を合わせる）。

## 声・音

- 声：Style-Bert-VITS2 の義奏 カナ（`Kana-Giso`、BOOTH 7026050：商用OK・クレジット不要）。length 0.95（15秒版は 0.85）
- BGM：`bgm/calm-pad-01.wav`（short-movie の `_shared/bgm` と同じ自作の生成音源、クレジット不要）。声より 18 dB 下
- 尺：15秒・30秒など依頼の秒数に、`voice.length` と `timing`（leadIn・linePause・scenePause・tailOut）で合わせる

## 守ること

- 効果・結果を約束しない（「必ずわかる」「治る」などを言わない）
