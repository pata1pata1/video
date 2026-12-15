# ai-drama（AIショートドラマ：横長の会話劇）

2026-12-15 作成（video-director の第1号案件「未来から届いた電話」から。ユーザー承認済みの新タイプ）。複数の人物・複数の声の会話劇を、**まず無料の絵コンテ版**で作り、ユーザーが承認したカットだけを **AI 映像**に差し替える。

## 共通remotionを使う（設計文書13章）

- 処理はすべて `../../remotion` の共通エンジン。入口は `scripts/lib/engine.mjs` の1ファイルだけ（→ `remotion/src/video-types/ai-drama/cli.mjs`）。Remotion は自前でインストールしない（共通 remotion の Node API で描画）
- core で賄うもの：VOICEVOX（`core/speech/voicevox.mjs`・複数話者 `core/speech/dialogue.mjs`）／音量・BGM・効果音・多重化・色空間（`core/media`）／字幕 SRT・VTT（`core/subtitles/srtFile.mjs`）／描画（`core/render/nodeApi.mts`）／project 管理・cleanup・prune（`core/projects`。type `ai-drama`）／**AI 生成の関所（`core/generation`：見積もり→承認→1回だけ実行→記録）**
- ai-drama 固有のもの：`drama.json` の形式（人物・声・カット・台詞・音）、`app/`（絵コンテの絵・人物の見た目・口の同期・波形・転換・字幕の見た目・生成映像の差し込み）、`_shared/`（音のプリセット・生成モデルの登録簿・例）

## 置き場所

- `app/`（アプリ。予約名）・`scripts/`・`test/`・`docs/`・`_shared/`（`drama.example.json`・`sound-presets.json`・`models.json`）
- 動画1本 = `ai-drama/<name>/`（`project.json`・`input/drama.json`・`input/generation/`（plan・approval）・`assets/`（references・clips・sfx・`asset-sources.json`・`generation-ledger.jsonl`）・`audio/`（soundtrack・lines・timeline・字幕）・`intermediate/`・`output/<name>.mp4`）
- video-director の案件から作るものは名前を **`vd-` で始める**（content-ops と区別）
- **Git（`ai-drama/.gitignore`、許可リスト方式）**：GitHub に上げるのは `.gitignore`・`CLAUDE.md`・`README.md`・`app/`・`scripts/`・`_shared/`・`test/` だけ（タイプ共通のコード・設定・テスト）。**案件フォルダ `<name>/`（台本 drama.json・声・生成映像・参照画像・plan・承認・費用台帳・project.json）は丸ごと Git 管理外**。新しい共通ファイルを足すときは `.gitignore` に `!/<名前>` を追加する。`_shared/` に実在の人物・個別案件の台本を置かない（例は架空の汎用サンプルだけ）

## 手順

```
node scripts/ad.mjs new --project=<name> [--from=<drama.json>]
node scripts/ad.mjs check --project=<name>
node scripts/ad.mjs voices --project=<name>                 # VOICEVOX（複数話者）→ 効果音・BGM → -16 LUFS／TP -1.5
node scripts/ad.mjs render --project=<name> --stills=all --sheet   # 各カットの代表コマを人が確認
node scripts/ad.mjs render --project=<name> --full          # 絵コンテ版 → output/<name>.mp4（既存は日時つきで残す）
```

本番の AI 映像（**有料。ユーザーの承認なしに run しない**）：

```
node scripts/ad.mjs generate estimate --project=<name> --shots=S03,S09   # 通信なし。モデル・秒数・費用・止まる理由
  → ユーザーに「モデル・秒数・費用・生成内容（プロンプト・参照画像）」を提示 → 明示の承認
node scripts/ad.mjs generate approve --project=<name> --plan=<plan> --cap-usd=<上限> --note="<ユーザーの言葉>"
node scripts/ad.mjs generate run --project=<name> --plan=<plan> --paid   # 1回だけ。失敗しても再試行しない
  → assets/clips/<shot>-takeN.mp4 を見て、採用するものだけ drama.json の "clip" に書く → voices → render
node scripts/ad.mjs generate status --project=<name>   # 成功・失敗・課金された可能性があり未確認（NOT SETTLED）のジョブ
node scripts/ad.mjs generate billing-checked --project=<name> --plan-digest=<12文字以上> --shot=<id> --note="<ユーザーが管理画面で確かめた内容>"
```

- **未確定の有料ジョブ（送信後に応答が無い・実行が途中で止まった・受理後に失敗）が1つでもある間は、新しい有料の見積もり・承認・送信はすべて止まる**（別の plan を先に承認していても止まる）。ユーザーがサービスの管理画面で課金・結果を確かめた後にだけ `generate billing-checked` で記録する（推測で記録しない）。実行中（run が終わっていない）の確認は記録できず、確認の後に受理・課金不明の失敗が起きたら再び未確定になる。「未確定の確認」と「送信の記録」は台帳ごとのロック（`generation-ledger.jsonl.send.lock`）の中で行うので、別の plan を同時に実行しても送信は1つだけ。ロックが残ったら（異常終了）、動いている run が無いことを確かめて人が消す

- 試験は `--mock`（同じ種類の無料モデル。ローカル ffmpeg）で、同じ関所を通る。`run --mock` は有料のジョブが1つでもあれば何も送らずに止まる。有料の plan は `run --paid` が無いと止まる
- 関所が実行時に確かめること（`core/generation`）：承認時と実行直前に**今の** `models.json`（価格・設定）と入力ファイル（sha256）で見積もり直し、1つでも違えば止める／plan ごとの実行済みマーカー（`assets/.generation-run-<digest>`、消さない）で同時起動・異常終了後でも1回だけ／出力を先に予約／plan・入力・出力はこの案件の中だけ（別案件の plan は拒否）／API キーは `https://queue.fal.run`・`https://api.replicate.com` にだけ送る（リダイレクトしない）／SDK を使わず POST は1回（Replicate の npm パッケージは 429・通信エラーで POST を再送するため使わない）／受理された時点で `job-accepted`（request id）を台帳に書き、その後の失敗は `billed: "unknown"`
- `_shared/models.json` の `fixed`（例：Kling の `generate_audio: false`）は変えられない。追加のパラメーターは `allowedParams` に書いたものだけ
- テスト：`node --test test/*.test.mjs`（通信なし・無課金。VOICEVOX が無ければ通しの試験は飛ばす）

## 安全ルール

- **有料生成**：`generate approve` はユーザーが明示的に承認したときだけ（推測・先回りで記録しない）。承認は1つの plan（digest）に1回。plan を変えたら見積もりからやり直す。上限（cap）を超える plan は動かない
- **自動再試行・無断の再実行は禁止**。失敗したら止めて報告する（`generation-ledger.jsonl` に記録が残る）
- **価格**：`_shared/models.json` の `priceStatus: "official"`（各社の公式ページで確認した値）で、確認から30日以内のものだけが見積もりに通る。推測の価格を書かない。`enabled: true` はユーザーが API キーとサービスの利用を決めた後だけ
- API キーは環境変数か `remotion/.env` だけ（表示・記録・commit しない。新規発行・変更はユーザーが行う）
- 人物：実在の人物に似せない（参照画像・プロンプト）。生成物は `asset-sources.json` に `provider: "ai-generated"`・`rightsStatus: "unknown"` で記録され、公開前に人が確認する
- 公開・アップロードはしない（別途の承認）。完成 MP4・生成した映像・素材を無断で消さない。cleanup は `../CLAUDE.md` の規則
- commit・push はユーザーの明示的な許可があるときだけ

## 品質

- 1920×1080／30fps／H.264 yuv420p（Remotion の JPEG コマは full range → `transcodeForDelivery` で BT.709 limited）／AAC 48kHz／-16 LUFS ±2・TP ≤ -1 dBTP（movie-trivia・claude-course と同じ横長の基準）
- 同じ人物は全カット同じ `look`（絵コンテ）・同じ `fixedPrompt` と参照画像（本番）。電話は左手・小物は右手など、脚本の動作と絵を合わせる
- 台詞のあるカットの長さは実際の音声から決まる（`pre`＋台詞＋`post`）。口の動き・波形・字幕はモーラの時刻から
- 生成映像は音を使わない（声は VOICEVOX のサウンドトラック）。S2V 用の `audio/lines/<shot>.wav` はカット全体の長さなので、生成映像の口はそのまま音と合う
- 全面の黒画面を2秒以上続けない（QC の黒画面判定。タイトルは背景をぼかして残す）
