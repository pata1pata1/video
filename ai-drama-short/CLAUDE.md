# ai-drama-short（縦型AIショートドラマ：9:16 の会話劇・連続ドラマ）

2026-12-16 作成（ユーザー承認済みの新タイプ）。YouTube Shorts・TikTok・Instagram Reels 向けの**縦型 9:16 専用**（1080×1920・30fps・-14 LUFS）。横長の `../ai-drama/` とは別のタイプで、横長の映像を切り抜いて作らない（縦型と横長を1つのタイプに混ぜない：設計文書14章）。複数の人物・複数の声の会話劇を、**まず無料の絵コンテ版**で作り、ユーザーが承認したカットだけを**縦型の AI 映像**に差し替える。尺・人物の数は案件ごとに決める。特定の生成 AI に依存しない（モデルは `_shared/models.json` の登録簿で選ぶ）。

## 共通remotionを使う（設計文書13章・23章）

- 処理はすべて `../../remotion` の共通エンジン。入口は `scripts/lib/engine.mjs` の1ファイルだけ（→ `remotion/src/video-types/ai-drama-short/cli.mjs`）。Remotion は自前でインストールしない
- **ドラマ共通の処理は `remotion/src/core/drama/`**（ai-drama と同じ1つのコード：new・check・voices・render・generate、案件の予算 `budget.mjs`、ファイルの置き場所 `projectFiles.mts`）。このタイプは縦型の設定と追加の処理（下記）だけを持つ
- core で賄うもの：VOICEVOX（複数話者 `core/speech/dialogue.mjs`）／音量・BGM・効果音・多重化・色空間（`core/media`）／字幕 SRT・VTT／描画（`core/render`）／project 管理・cleanup・prune・監査記録（`core/projects`。type `ai-drama-short`）／**AI 生成の関所（`core/generation`：見積もり→承認→1回だけ実行→記録）**
- ai-drama-short 固有のもの：縦型の `app/`（Composition `DramaShort`。縦型の絵コンテ・人物の構図・スマートフォン画面・安全領域の内側の字幕とテロップ・話数）、`_shared/`（`drama.example.json`・`models.json`＝縦型の生成モデルと能力・`sound-presets.json`・`safe-areas.json`・`series/`）、縦型の検査（9:16 以外の画像・映像・モデルを拒否）、720×1280 → 1080×1920 の拡大、シリーズ、`import-image`、`safe-preview`、**案件全体の予算**

## 置き場所

- `app/`（予約名）・`scripts/`・`test/`・`docs/`・`_shared/`
- 動画1本 = `ai-drama-short/<name>/`（`project.json`・`input/drama.json`・`input/generation/`（plan・approval・`budget.json`）・`assets/`（references・clips・sfx・`asset-sources.json`・`generation-ledger.jsonl`）・`audio/`・`intermediate/`（`upscaled/`・`render-public/`・`safe-preview/`・`stills/` など）・`output/<name>.mp4`）
- **シリーズ共通素材**：`_shared/series/<id>/series.json`（人物・声・声の効果・生成の画風・参照画像の一覧と SHA-256・出典）と参照画像。各話の `drama.json` の `"series": { "id", "episode" }` で読み込む（各話に同じ名前があれば各話が優先）。`series-sync` で各話の `assets/references/series/<id>/` に**コピー**（リンクしない・上書きしない・SHA-256 が記録と違えば止まる）して出典台帳に記録。`_shared/` は cleanup・prune の対象外。実在の人物・個別案件の素材は GitHub に上げない（`_shared/` に置くのは架空の例だけ。実際のシリーズ素材を置くときは `.gitignore` で除外するか、ユーザーと置き場所を決める）
- video-director の案件から作るものは名前を **`vd-` で始める**
- **Git（`.gitignore`、許可リスト方式）**：GitHub に上げるのは `.gitignore`・`CLAUDE.md`・`README.md`・`app/`・`scripts/`・`_shared/`・`test/` だけ。**案件フォルダ `<name>/` は丸ごと Git 管理外**

## 手順

```
node scripts/ads.mjs new --project=<name> [--from=<drama.json>]
node scripts/ads.mjs check --project=<name>
node scripts/ads.mjs series-sync --project=<name>            # シリーズの参照画像を案件へコピー（シリーズを使うとき）
node scripts/ads.mjs import-image --project=<name> --file=<画像> --as=<名前.png> --source="<どこで作ったか>" [--generator=<ツール> --prompt=<文>]
node scripts/ads.mjs voices --project=<name>                 # VOICEVOX／Style-Bert-VITS2（複数話者・感情）→ 効果音・BGM → -14 LUFS／TP -1.5
node scripts/ads.mjs render --project=<name> --stills=all --sheet   # 各カットの代表コマを人が確認
node scripts/ads.mjs safe-preview --project=<name> [--stills=S01,S02|all]   # 安全領域を重ねた確認画像（intermediate/safe-preview/）
node scripts/ads.mjs render --project=<name> --full          # 絵コンテ版 → output/<name>.mp4
```

本番の縦型 AI 映像（**有料。ユーザーの承認なしに run しない**）：

```
（ユーザーが案件全体の上限を承認）
node scripts/ads.mjs generate budget --project=<name> --cap-usd=<案件の上限> --note="<ユーザーの言葉>"
node scripts/ads.mjs generate estimate --project=<name> --shots=S02,S04   # 通信なし。縦型の検査・費用・止まる理由
  → ユーザーに「モデル・秒数・費用・生成内容（プロンプト・9:16 の最初の画像）」を提示 → 明示の承認
node scripts/ads.mjs generate approve --project=<name> --plan=<plan> --cap-usd=<上限> --note="<ユーザーの言葉>"
node scripts/ads.mjs generate run --project=<name> --plan=<plan> --paid   # 1回だけ。失敗しても再試行しない
  → assets/clips/<shot>-takeN.mp4 を見て、採用するものだけ drama.json の "clip" に書く → voices（720x1280 は 1080x1920 に拡大）→ render
node scripts/ads.mjs generate status --project=<name>   # ジョブの状態と案件の予算（確定・未確定・予約・残り）
node scripts/ads.mjs generate billing-checked --project=<name> --plan-digest=<12文字以上> --shot=<id> --note="<ユーザーが管理画面で確かめた内容>"
```

- 試験は `--mock`（無料・ローカル ffmpeg）。`--model=mock-i2v-720` は 720×1280 の縦型映像を作る（拡大の確認用）
- **声（VOICEVOX・Style-Bert-VITS2・感情）・セリフのない案件・口合わせ（`generate estimate --lipsync`）**：`../ai-drama/CLAUDE.md` の「声と口合わせ」が正本（2026-12-17、両タイプ共通）。縦型では元テイクは 9:16 だけ（横長のテイクは切り抜かず拒否）、有料の口合わせモデルは `capabilities.aspectRatios` に `"9:16"` と `aspectRatioSource: "input-video"` が必要、採用した口合わせのテイクも `voices` で 1080×1920 に拡大して等速で再生する
- テスト：`node --test "test/*.test.mjs"`（通信なし・無課金。API キーの環境変数を消し、本物の `remotion/.env` の中身は使わない。VOICEVOX が無ければ通しの試験は飛ばす）

## 縦型の規則

- **9:16 だけ**：`drama.json` の `video` は 1080×1920・30fps。`clip` と生成の最初の画像（`generate.image`）は 9:16（誤差1%）でなければ止まる（**横長・正方形を切り抜いて使わない**）。960 未満の高さは拒否、1280 未満は警告
- **720p の生成映像**：`voices` のときに FFmpeg（lanczos・CRF 16）で 1080×1920 に拡大し `intermediate/upscaled/` に置く（元の clip は変えない）。描画は `intermediate/render-public/` に使う映像だけをコピーして行う（`assets/` を描画に直接渡さない）。顔・口元のぼけは代表コマで人が確認
- **モデルの能力**：有料モデルは `_shared/models.json` の `capabilities.aspectRatios` に `"9:16"` があるものだけ見積もりに通る。`aspectRatioSource: "input-image"`（Kling など、比率は最初の画像から）なら 9:16 の画像が必須、`"parameter"` なら `fixed.aspect_ratio: "9:16"` が必須。縦型で一度も試していないモデルは `enabled: false`（`verified9x16: null`）。ユーザーの承認で有効にしたもの：`fal-kling-v3-std-i2v`・`fal-kling-lipsync`（2026-12-17。縦型の試験で 720x1280 を確認。テストの `USER_ENABLED` に同じ一覧）。**自動の再試行・モデルの自動切り替えはしない**
- **構成**：カットの `role`（`hook`・`build`・`turn`・`reveal`・`cliffhanger`・`outro`）と `framing`（`close-up`・`medium`・`wide`・`insert`）。最初のカットは `hook`（0〜2秒で引き込む。テロップは大きく安全領域の上端）。人物は画面の上半分の中央に顔、2人は上下に重ねる（`two-shot`、`props.with`）
- **安全領域**（`_shared/safe-areas.json`）：字幕・テロップ・話数は、`drama.json` の `platforms`（既定は3媒体すべて）の各辺の最大値の内側にだけ置く。`drama.json` の `safeArea` で案件ごとに上書きできる。**Instagram Reels は Meta 広告ガイドの割合（上14%・下35%・左右6%）を換算した値、YouTube Shorts・TikTok は公式のピクセル値が無いため独自の暫定値**（2026-12-16）。媒体の UI は変わるので、公開前に `safe-preview` と実機で確かめ、値は `safe-areas.json` で直す

## 安全ルール

- **有料生成**：`generate approve`・`generate budget` はユーザーが明示的に承認したときだけ。承認は1つの plan（digest）に1回。plan・モデル・入力素材（SHA-256）・価格が変われば承認は通らない（見積もりからやり直す）
- **案件全体の予算**（`input/generation/budget.json`、`remotion/src/core/drama/budget.mjs`）：有料の plan は、予算が無ければ承認も実行もできない。承認のときと実行の直前に「確定（job-done の見積もり額）＋未確定（送信後に結果が無い・課金不明の失敗。確認後も金額が記録されないので満額で数える）＋予約（承認済みで未実行の plan の上限・実行中の plan の未送信分）＋この plan」が予算以内かを確かめる。**未確定のジョブがあれば止まる**。承認・実行・予算の変更は案件ごとのロック（`input/generation/budget.lock`）で1つずつ（実行は終わるまで保持）。予算を確定済みの額より下げることはできない。増額は履歴として残る
- **自動再試行・無断の再実行・モデルの自動切り替えは禁止**。失敗したら止めて報告する
- **失敗の記録と診断**（2026-12-17。横長と共通。詳しくは `../ai-drama/CLAUDE.md` 安全ルール）：`job-failed` に安全な `diagnostic` だけが残る。理由が足りないときはユーザーの承認を得てから `node scripts/ads.mjs generate diagnose --project=<name> --request=<ID>`（表示だけ）→ `--confirm-read-only-query` で診断を1回（fal は状態と結果の GET を各1回、Replicate は GET 1回）。課金不明は解除されない（`generate billing-checked` は人の確認後）
- **入力ファイルの送信方式**（2026-12-18。横長と共通。詳しくは `../ai-drama/CLAUDE.md` 安全ルール）：`inputTransport: "upload"` のモデル（Kling LipSync）は fal の公式アップロードで送る。素材と生成物は24時間で fal から消える設定、リクエスト履歴に残さない、URL は記録しない（期限内は URL を知る人なら見られる）。アップロード中の失敗は課金未確定
- **価格**：`priceStatus: "official"`・確認から30日以内だけが通る。実行直前に公式の料金ページ／料金 API で確かめ直す
- API キーは環境変数か `remotion/.env` だけ（表示・記録・commit しない）
- 人物：実在の人物に似せない。外部で作った画像（`import-image`）・生成物は `asset-sources.json` に `rightsStatus: "unknown"` で記録され、公開前に人が確認する。AI への入力の可否が分からない外部素材は使わない
- 公開・アップロードはしない（別途の承認）。完成 MP4・生成した映像・素材・シリーズ共通素材を無断で消さない
- commit・push はユーザーの明示的な許可があるときだけ

## cleanup・prune と監査記録（2026-12-16 ユーザー承認。ai-drama と同じ）

- **ai-drama と同じ規則**（`../ai-drama/CLAUDE.md` の「cleanup・prune と監査記録」を正本とし、タイプ名を `ai-drama-short` に読み替える）。`../CLAUDE.md` の 2026-11-26「確認せずに削除」規則の**例外**。content-ops の自動運用・自動 cleanup・prune の対象外
- 監査記録：費用・ジョブ台帳 `assets/generation-ledger.jsonl`・計画と承認と**案件の予算** `input/generation/*`・実行済みマーカー `assets/.generation-run-*`・出典台帳 `assets/asset-sources.json`・`project.json`（台本 `input/drama.json` は対象外）。保管先は `<VIDEO_PROJECTS_ROOT>/.audit/ai-drama-short/<name>/archives/<時刻>/`（`--audit-root=`／`VIDEO_AUDIT_ROOT` で変更可）。無期限で保持し、自動では消さない。GitHub に上げない
- `video:cleanup` も `video:prune` も**それぞれユーザーの明示的な承認が必須**（`--dry-run` → FINGERPRINT を見せる → ユーザーが明示したら `--record-approval --expect-fingerprint=… --note="…"` → `--confirm-delete=<name>`／`--confirm-prune=<name>` と `--expect-fingerprint`）。承認は種類（cleanup／prune）・projects root・案件・fingerprint・記録に結び付き1回だけ有効。削除の直前に保管先を SHA-256 で再検証。支払い未確定・lock（`budget.lock` を含む）・reserved・保管失敗・ハッシュ不一致なら何も消さない
- `video:prune` の対象は `intermediate/` の `render-public`・`video-silent.mp4`・`video-bt709.mp4`・`audio-work`・`cache`・`stills`・`upscaled`・`safe-preview`（すべて作り直せる）。`completed` なら未公開でも可
- 保管の確認・復元：`npm run video:audit-archive -- --type=ai-drama-short --project=<name> [--list]`、`-- --verify=<保管フォルダ> [--restore-to=<新しい絶対パス>]`
- **途中で止まったときの復旧**：`../ai-drama/CLAUDE.md` の「途中で止まったときの復旧」と同じ（`.deleting-*` を手で削除しない。`video:audit-archive --verify` で保管を、フォルダの中身と `.cleanup-log.jsonl` を確かめてから名前を戻し、`--dry-run` からやり直す）

## 品質

- 1080×1920／30fps／H.264 yuv420p（BT.709）／AAC 48kHz／**-14 LUFS ±2・TP ≤ -1 dBTP**（video-director の `vertical-short`。short-movie と同じ。音量はトゥルーピークの上限を優先するため、効果音が強いと -14 より少し小さくなる）
- 同じ人物は全カット・全話で同じ `look`（絵コンテ）・同じ `fixedPrompt`・シリーズの参照画像（本番）
- 台詞のあるカットの長さは実際の音声から決まる。絵コンテの口の動き・波形・字幕はモーラの時刻から（SBV2 のセリフは波形から）。本番映像の口は口合わせ（`lipSync`、別工程・有料・承認制）で合わせる
- 生成映像は音を使わない（声は VOICEVOX／Style-Bert-VITS2 のサウンドトラック）
- 字幕は安全領域の内側・最大2〜3行（長い台詞は分ける）。全面の黒画面を2秒以上続けない

## 未実装（後から足せる設計）

- OpenAI 画像生成 API の直接の組み込み（今は外部で作った画像を `import-image` で取り込む。足すときは `core/generation` のプロバイダーとして）
- 複数の参照画像による動画生成（`core/generation` の入力は image・audio・endImage・video だけ。Kling の `elements` などは入力の種類を足してから）
- 1つの画面で複数の人物を口合わせする機能（初期版は1カットに話者1人）・静止画＋音声から話す映像を作るモデルの有効化（仕組みは `s2v` として既存）
- 外部ストレージへの監査バックアップ
- （2026-12-17 実装済み：会話劇での Style-Bert-VITS2・感情・口合わせ。`../ai-drama/CLAUDE.md` の「声と口合わせ」）
