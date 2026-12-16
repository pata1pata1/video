# ai-drama-short

縦型 9:16（1080×1920・30fps・-14 LUFS）の AI ショートドラマ（会話劇・連続ドラマ）。YouTube Shorts・TikTok・Instagram Reels 向け。共通エンジン `../../remotion`（`src/core/drama/`＝ai-drama と共通のドラマ処理、`src/video-types/ai-drama-short/`＝縦型の設定と追加処理）で作る。規則と手順は `CLAUDE.md`。

```
node scripts/ads.mjs new --project=my-ep1 --from=_shared/drama.example.json
node scripts/ads.mjs check --project=my-ep1
node scripts/ads.mjs voices --project=my-ep1            # VOICEVOX ENGINE（127.0.0.1:50021）が必要
node scripts/ads.mjs render --project=my-ep1 --stills=all --sheet
node scripts/ads.mjs safe-preview --project=my-ep1
node scripts/ads.mjs render --project=my-ep1 --full
```

- `drama.json`：ai-drama と同じ形式（characters・speakers・voiceTracks・shots・sound）に、縦型の `series`（`{ id, episode }`）・`platforms`（`youtube-shorts`・`tiktok`・`instagram-reels`）・`safeArea`（上書き）・カットの `role`（hook など）・`framing`（close-up など）を足したもの。`video` は 1080×1920・30fps 固定
- 絵コンテの絵：`character-close`・`room-wide`（`framing` で構図）・`two-shot`・`phone-ring`・`phone-message`・`phone-log`・`voice`・`prop-closeup`・`title`（話数つき）・`text-card`
- `_shared/series/<id>/series.json`：シリーズ共通の人物・声・画風・参照画像
- `_shared/safe-areas.json`：媒体ごとの安全領域（Instagram は Meta 広告ガイドの割合、YouTube・TikTok は暫定値）
- `_shared/models.json`：縦型の生成モデルと能力（有料モデルは縦型の接続試験の承認まで無効）
- 有料の AI 映像は案件の予算（`generate budget`）と plan ごとのユーザー承認が必要。1回だけ・再試行なし
- テスト：`node --test "test/*.test.mjs"`（無課金・通信なし）
