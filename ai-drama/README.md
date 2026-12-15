# ai-drama

横長（1920×1080）の AI ショートドラマ。手順・規則は CLAUDE.md。

## drama.json（要点）

| 項目 | 内容 |
|---|---|
| `title`・`storyboardLabel` | 題名・絵コンテ表示（clip の無いカットの左上） |
| `video` | `{ width: 1920, height: 1080, fps: 30 }`（これ以外は拒否） |
| `characters.<id>` | `name`・`look`（絵コンテの見た目：skin・hair・hairStyle〈short-part／receding〉・brow・glasses・mole・wrinkles・outfit）・`fixedPrompt`（本番の生成で毎回先頭に入れる固定の特徴）・`references` |
| `voiceTracks.<name>` | `{ effect: "none" | "phone" | "room" }`（`_shared/sound-presets.json` の voiceEffects） |
| `speakers.<id>` | `character`・`voice`（VOICEVOX `styleId`・`speedScale` など）・`track`・`subtitleColor`・`credit` |
| `shots[]` | `id`・`scene`・`visual`・`character`・`line`（`speaker`・`text`）または `duration`・`pre`／`post`・`card`・`transition`（cut／fade-from-black／fade-to-black）・`expression`・`intensity`・`lookAtPhone`・`phone`・`props`・`vehicleAt`・`clip`（採用した映像）・`generate`（`model`・`image`・`prompt`・`seconds`） |
| `sound` | `ambience`（`preset`・`scenes` または `fromShot`／`untilShot`・`gainDb`）・`sfx`（`preset` または `file`・`shot`・`at`・`gainDb`）・`bgm`（`preset` または `file`・`belowVoiceDb`） |
| `generationStyle` | 生成のプロンプトの末尾に毎回つける画風 |

絵コンテの `visual`：room-wide・phone-ring・character-close・voice・prop-closeup・phone-log・street-wide・street-vehicle・phone-message・title・text-card（それ以外は名前入りの仮カード）。

## 生成モデル（`_shared/models.json`）

| キー | サービス | 種類 | 単価 | 状態（2026-12-15） |
|---|---|---|---|---|
| mock-i2v・mock-s2v・mock-image | ローカル ffmpeg | 試験 | 無料 | 使える |
| fal-kling-v3-pro-i2v | fal.ai | 画像→動画 | $0.112/秒（音声なし、公式） | 無効（FAL_KEY 未設定） |
| replicate-wan-2.2-s2v | Replicate | 音声→口の動き | 公式ページに記載なし | 見積もりで止まる |
| replicate-flux-kontext-pro | Replicate | 参照画像 | 公式ページに記載なし | 見積もりで止まる |
| Veo 3.1（Gemini API） | — | — | — | 2026-10-22 提供終了 |
