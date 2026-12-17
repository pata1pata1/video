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
node scripts/ad.mjs voices --project=<name>                 # VOICEVOX／Style-Bert-VITS2（複数話者・感情）→ 効果音・BGM → -16 LUFS／TP -1.5
node scripts/ad.mjs render --project=<name> --stills=all --sheet   # 各カットの代表コマを人が確認
node scripts/ad.mjs render --project=<name> --full          # 絵コンテ版 → output/<name>.mp4（既存は日時つきで残す）
```

本番の AI 映像（**有料。ユーザーの承認なしに run しない**）：

```
（ユーザーが案件全体の上限を承認。2026-12-17 から横長も必須）
node scripts/ad.mjs generate budget --project=<name> --cap-usd=<案件の上限> --note="<ユーザーの言葉>"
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

## 声と口合わせ（2026-12-17 ユーザー承認。ai-drama-short と共通：`remotion/src/core/speech`・`core/drama`）

- **声のエンジン**：話者ごとに `voice` で選ぶ。`engine` を書かなければ VOICEVOX（`styleId` 必須。既存の台本はそのまま同じ音声になる）。Style-Bert-VITS2 は `{ "engine": "sbv2", "model": "<model_assets のフォルダ名>", "style": "Neutral", "length": 1, "gainDb": 0 }`（ローカルの CPU。`SBV2_HOME`、既定 `~/sbv2/Style-Bert-VITS2`。モデルは Git に入れない）
- **感情**：話者の `voice.emotions`（SBV2 は `"joy": { "style": "Happy" }`、VOICEVOX は `styleId`・`speedScale` など）を、セリフの `"emotion": "joy"` で使う。登録の無い感情・モデルに無いスタイルは合成の前に止まる
- **形式と音量**：全セリフを1つの WAV 形式（VOICEVOX の 24kHz・モノラル・16bit）にそろえる。SBV2 のセリフは VOICEVOX と同じくらいの音量（各セリフのピーク -12 dBFS、そこから `gainDb`）に合わせる（SBV2 はそのままだと約10dB大きい）。カットの長さは実際の音声から。SBV2 の口の動き（絵コンテ）は波形から作る（VOICEVOX は不要）
- **セリフのない案件**：話者もセリフも無く、`duration` だけのカットで作れる（声のエンジン不要。効果音・BGM も無ければ無音のサウンドトラック）。ダミーのセリフを足さない
- **SBV2 モデルの利用条件**（2026-12-17、公式で確認）：`jvnv-F1-jp`・`jvnv-F2-jp`・`jvnv-M1-jp`・`jvnv-M2-jp` は **CC BY-SA 4.0**（JVNV コーパスを継承。Hugging Face の litagin/style_bert_vits2_jvnv、Style-Bert-VITS2 の docs/TERMS_OF_USE.md）。ライセンス上は商用可。指定のクレジット文は無いが表示は必要（例：「音声: Style-Bert-VITS2 JVNVモデル jvnv-F1-jp / JVNVコーパス（東京大学 猿渡・高道研究室, CC BY-SA 4.0）」を話者の `credit` と概要欄に）。**合成した音声に継承（SA）が及ぶかは公式に記載が無く未確定**（安全側に扱う）。スタイルは4モデルとも Neutral・Angry・Disgust・Fear・Happy・Sad・Surprise（このPCの config.json で確認）。ほかのモデル（あみたろ・小春音アミ・購入モデルなど）は使う前にそれぞれの規約を確認する
- **口合わせ（リップシンク）**：映像生成とは別の工程。セリフのあるカットに `"lipSync": { "model": "<口合わせモデル>", "video": "clips/<shot>-takeN.mp4" }`（`video` を省くとそのカットの `clip`）

```
node scripts/ad.mjs voices --project=<name>     # セリフ音声 audio/lines/<shot>.wav（カット全体の長さ）を確定
node scripts/ad.mjs generate estimate --project=<name> --shots=S03 --lipsync   # 通信なし。元テイク＋セリフ音声 → 新しいテイク
  → ユーザーに「モデル・秒数・費用・元テイク・セリフ」を提示 → 明示の承認 → approve → run --paid（1回だけ）
  → assets/clips/<shot>-lipsync-takeN.mp4 を人が見て、採用するものだけ drama.json の "clip" に書く → voices → render
```

  - 元のテイク・音声は上書きしない（別のテイクとして保存）。元テイクと音声の SHA-256 は承認の digest に入り、承認後に差し替えると送信しない
  - 見積もりで止まるもの（何も書かない）：横長なら 16:9、縦型なら 9:16 以外の元テイク（切り抜かない）／カットより短い元テイク／モデルの入力条件（長さ・大きさ・ファイルサイズ。`models.json` の `inputLimits`）を外れるもの。承認・実行の直前にも同じ検査をする
  - 課金は元テイクの実際の秒数を、各社の単位で切り上げて見積もる（`unitStep`。Kling LipSync は5秒単位：3秒でも5秒分）
  - 採用したテイクは**等速だけ**で再生する（引き伸ばさない。カットより短いと止まる）。`voices` のとき、そのテイクが**今の**セリフ音声から作られたこと（台帳と plan の SHA-256）を確かめ、セリフ・声・感情・速さ・前後の間が変わっていれば止まる（元のテイクに戻すか作り直す）。記録の無い「-lipsync-」の名前のファイルも使わない
  - 最終の音声は常にこのタイプが作る日本語のサウンドトラック（生成映像の音は使わない）。解像度は、横長は描画で 1920×1080 に、縦型は `voices` で 1080×1920 に拡大する
  - 初期版は1カットに話者1人（2人が同じ画面で話すときは切り返しのカットに分ける）
  - モデル（`_shared/models.json`、有料はどれも `enabled: false`）：`fal-kling-lipsync`（標準候補。$0.014/秒・5秒単位、映像2〜10秒・各辺720〜1920px・100MB以下、音声2〜60秒・5MB以下。日本語の品質は未検証）／`fal-sync-lipsync-2-pro`（高品質候補。$5/分を秒 $0.0834 で計上、`sync_mode: cut_off` 固定。公式に言語を問わないと記載）／`mock-lipsync`（無料の試験用。口は変わらず上端に赤い帯）。有料の試験の費用をユーザーが承認してから有効にする。Kling LipSync は音声2秒以上が必要（短いセリフは `post` でカットを延ばす）
  - 映像生成と口合わせの費用は、案件全体の予算で合算される

## 安全ルール

- **有料生成**：`generate approve` はユーザーが明示的に承認したときだけ（推測・先回りで記録しない）。承認は1つの plan（digest）に1回。plan を変えたら見積もりからやり直す。上限（cap）を超える plan は動かない。`--cap-usd` は金額の明示が必須（値の省略・空・数値でないものは拒否。省略で $1 になる扱いは 2026-12-16 に廃止）
- **案件全体の予算**（2026-12-17 から横長も。ユーザー決定）：ai-drama-short と同じ仕組み（`../ai-drama-short/CLAUDE.md` の安全ルール）。有料の plan は、予算（`generate budget`、ユーザーの承認のあとだけ）が無ければ承認も実行もできない。映像生成と口合わせの費用を合算する。それ以前からある案件にも自動では設定しない（使うときにユーザーの承認で設定）。過去の承認・台帳は変えない。承認できる plan は `input/generation/plan-*.json` だけ
- **自動再試行・無断の再実行・モデルの自動切り替えは禁止**。失敗したら止めて報告する（`generation-ledger.jsonl` に記録が残る）
- **失敗の記録と診断**（2026-12-17。ai-drama-short と共通、設計は `remotion/docs/video-platform-architecture.md` 22章）：失敗した有料ジョブは `job-failed` の `diagnostic` に、段階・HTTP ステータス・既知のエラー種別・問題の入力欄名・リクエスト ID・課金単位だけが残る（キー・署名付き URL・入力データ・提供元の文章は残らない。分からないものは `unknown`）。理由が足りないときは、**ユーザーの承認を得てから**読み取り専用の問い合わせをする：
  - `node scripts/ad.mjs generate diagnose --project=<name> --request=<ID>` … 送る予定の GET を表示するだけ（何も送らない）
  - 承認後に `--confirm-read-only-query` を付けて1回実行（fal は状態と結果の GET を各1回、Replicate は GET 1回）→ 台帳に `job-diagnosed` が残る。応答が途中で切れた・大きすぎるときは何も記録せず止まる。素材の再送信・再試行はしない
  - 診断しても**課金不明（billed: unknown）は解除されない**。管理画面で請求を確かめた後、`generate billing-checked` で人が記録する
- **入力ファイルの送信方式**（2026-12-18 ユーザー承認。ai-drama-short と共通）：`_shared/models.json` のモデルごとの `inputTransport`。既定はデータ URI（小さな画像向け。既存の画像→動画はこのまま）、`"upload"` は fal の公式アップロード（Kling LipSync はこちら）。本人の写真・映像・声を扱うため、アップロードした素材と生成物は **24時間で fal から消える**設定で送り、fal のリクエスト履歴にも残さない（`X-Fal-Store-IO: 0`）。アップロード先の URL は台帳に残さない。なお fal の既定どおり、**期限内（24時間）は URL を知る人なら誰でも見られる**（非公開設定はモデルが読めるか公式に記載がないため使わない）。生成物は fal のファイル用ホスト（`fal.media`）からだけ受け取り、転送先も同じホストに限る。送信方式は plan と承認に含まれる（変えたら見積もりからやり直し）。アップロード料金は公式に記載が無いので、アップロード中の失敗は課金未確定として扱う
- **価格**：`_shared/models.json` の `priceStatus: "official"`（各社の公式ページで確認した値）で、確認から30日以内のものだけが見積もりに通る。推測の価格を書かない。`enabled: true` はユーザーが API キーとサービスの利用を決めた後だけ
- API キーは環境変数か `remotion/.env` だけ（表示・記録・commit しない。新規発行・変更はユーザーが行う）
- 人物：実在の人物に似せない（参照画像・プロンプト）。生成物は `asset-sources.json` に `provider: "ai-generated"`・`rightsStatus: "unknown"` で記録され、公開前に人が確認する
- 公開・アップロードはしない（別途の承認）。完成 MP4・生成した映像・素材を無断で消さない。cleanup は下の「cleanup・prune と監査記録」（`../CLAUDE.md` の 2026-11-26「確認せずに削除」規則の**例外**）
- commit・push はユーザーの明示的な許可があるときだけ

## cleanup・prune と監査記録（2026-12-16 ユーザー承認）

- **監査記録**（`remotion/src/core/projects/audit.mts`、`typeLayout.mts` の `audit`）：費用・ジョブ台帳 `assets/generation-ledger.jsonl`・計画と承認 `input/generation/*`・1回だけ実行の印 `assets/.generation-run-*`・出典台帳 `assets/asset-sources.json`・`project.json`。台本 `input/drama.json` は対象外。保管先は `<VIDEO_PROJECTS_ROOT>/.audit/ai-drama/<name>/archives/<時刻>/`（`files/`・`manifest.json`＝各ファイルの SHA-256・`manifest.sha256`）。承認は同じ場所の `approvals/`。`--audit-root=` か `VIDEO_AUDIT_ROOT`（環境変数・`remotion/.env`）で変えられる（外部ストレージへのバックアップ用。今は外部接続なし）。**無期限で保持し、自動では消さない。GitHub に上げない**（`../.gitignore` の `**/.audit/`）
- **保管先の条件**（変えたときも同じ）：プロジェクト・タイプフォルダ・remotion の中は不可／保管先やその上の階層に symlink・junction があれば不可（macOS の `/var`→`/private/var` のような場所は実体のパスで指定する）／Git の作業ツリーの中なら、保管先のフォルダそのものと、そこに書く全種類のファイル（承認・使用済みの印・lock・manifest・各記録）が ignore されていて、かつ Git が中のファイルを追跡していないこと（`git check-ignore --no-index`・`git ls-files` で確認。`*.json` だけの ignore などは不可。git が答えられなければ不可）
- **`video:cleanup`（完成MP4ごと削除）はユーザーの明示的な承認が必須**。確認せずに削除しない。手順：
  1. `npm run video:cleanup -- --type=ai-drama --project=<name> --dry-run` → AUDIT（保管する記録・未確定ジョブ・保管先・空き容量）と `DELETABLE` をユーザーに見せる
  2. ユーザーが「削除してよい」と明示したときだけ `--record-approval --expect-fingerprint=<FINGERPRINT> --note="<ユーザーの言葉・日時>"`（何も消さない。`--dry-run` と一緒には使えない。承認は種類 `cleanup`・projects root・案件・その FINGERPRINT・その監査記録に結び付き、1回だけ有効。メモに秘密情報らしき文字列があれば記録しない）
  3. `--confirm-delete=<name> --expect-fingerprint=<FINGERPRINT>`：記録を保管して SHA-256 を照合 → 承認を使用済みに → rename → 記録をもう一度照合し、**保管先そのもの（全ファイルと manifest の SHA-256）も削除の直前にもう一度検証** → `.cleanup-log.jsonl` に `cleanup-started` → 削除 → 消えたことを確かめてから `cleanup`（途中で止まれば `cleanup-incomplete`）
- **拒否される条件**：支払い未確定のジョブ（送信後に結果が無い・`billed: unknown`、`generate billing-checked` が無い）・run-end の無い生成・lock（`*.lock`）・`*.reserved`・ダウンロード／変換／書き込み途中のファイル・**台帳の不備**（JSON でない行、未知の event、`at`・`planDigest`（64桁）・ジョブの `id`（英数字と `._-`、秘密情報らしいものは不可）の欠けや不正、`job-failed` の `billed` が生成側の値（`no`・`no (not sent)`・`unknown`・`unknown (sent, no answer)`）以外。不備のある台帳は集計も表示もせず、エラーには行番号だけを出す）・大文字小文字の違う記録（`Assets/…` など。保管から漏れるため）・symlink／junction・記録に秘密情報らしき文字列・保管先の空き容量不足（記録＋64MB）・上の「保管先の条件」違反・同時実行（保管先の `.lock`）・前回の途中で残った `.deleting-<name>-*`・保管の失敗・ハッシュ不一致・承認なし／使用済み／種類違い／fingerprint 違い／別の projects root。どれも何も消さずに止まる
- **未公開の案件**（納品だけ）は `video:cleanup` が拒否する（published が必須のまま。拡張しない）。消す必要があるときは、先に `npm run video:audit-archive -- --type=ai-drama --project=<name>` で記録を保管し、ユーザーの承認を得てから。**監査記録を保管せずに手で削除しない**
- **`video:prune`（中間ファイルだけ）もユーザーの明示的な承認が必須**（cleanup の承認とは別。種類 `prune`）。ai-drama は `completed`（`video:mark-completed`）なら**未公開でも**可。対象は `intermediate/` の `render-public`・`video-silent.mp4`・`video-bt709.mp4`・`audio-work`・`cache`・`stills` だけで、監査記録・完成MP4・生成した映像・参照画像・音声は消さない。生成の実行中（lock・reserved・run-end なし）や台帳の不備は拒否。手順：`--dry-run`（FINGERPRINT をユーザーに見せる）→ ユーザーが明示したら `--record-approval --expect-fingerprint=<FINGERPRINT> --note="…"` → `--confirm-prune=<name> --expect-fingerprint=<FINGERPRINT>`（`--expect-fingerprint` 必須。記録は `prune-started` → `prune`）
- **保管した記録の確認と復元**：`npm run video:audit-archive -- --type=ai-drama --project=<name> --list`（一覧と検証。途中で止まった `.partial` は `PARTIAL` として別に出る＝保管記録ではない）／`-- --verify=<保管フォルダ>`（manifest と SHA-256 を照合。cleanup の記録がこの保管を指していれば、そこに残した manifest の SHA-256 とも照合）／`-- --verify=<保管フォルダ> --restore-to=<新しい絶対パス>`（存在しない新しいフォルダへコピーして照合。タイプフォルダ・保管先・remotion の中は不可。Git の作業ツリーの中なら、復元先とそこに写す全ファイルが ignore されていること（GitHub への誤登録を防ぐ）。保管フォルダの中に symlink・junction があれば何も読まずに止まる。`--dry-run` と一緒には使えない。戻すときは中身を確かめてから手で写す）
- **manifest の改ざんで分かること・分からないこと**：保管したファイルの変更・欠け・追加、`manifest.json` と `manifest.sha256` の不一致、manifest の合計サイズ・記録の fingerprint の食い違い、（cleanup の場合）削除時に `.cleanup-log.jsonl` へ書いた manifest の SHA-256 との違いは見つかる。**保管先と cleanup の記録の両方を書き換えられる人が、すべてを矛盾なく作り直した場合は見つけられない**。これを防ぐには別の場所への写し（外部バックアップ・書き換えできない保存先。今回は未実装）が要る
- **途中で止まったときの復旧**（自動では何も消さない・直さない）：
  - 保管の途中で止まった → `archives/<時刻>.partial` が残る（案件はそのまま）。中身を確かめてから人が別の場所へ移す。次の cleanup は新しい時刻で保管し直す
  - `.lock` が残った → ほかに cleanup・prune・保管が動いていないことを確かめてから人が消す
  - rename の後に止まり、元の名前に戻せなかった → 案件は `<タイプ>/.deleting-<name>-<時刻>/` にそのまま残り、`.cleanup-log.jsonl` に `cleanup-aborted`（`leftAt`）が残る。その案件の cleanup・prune は拒否される。①`video:audit-archive --verify=<保管フォルダ>` で保管を確認 ②元の名前の場所をふさいでいるものを確かめて退ける ③`.deleting-<name>-<時刻>` を `<name>` へ手で名前を戻す ④`--dry-run` からやり直す（承認は使用済みなので取り直す）
  - `npm run video:doctor` は、ai-drama に残った `.deleting-*` を「手で削除」ではなく、この復旧手順に従うよう案内する（他のタイプの案内は従来どおり）
  - ログが `cleanup-started` だけで `cleanup` が無い → 削除の途中で止まった。`.deleting-<name>-*` が残っていれば保管を確認してからユーザーに相談する（記録は保管済み）
- 電源断に備え、保管したファイル・manifest・承認・使用済みの印・ログの行は書き込みのたびに全バイトを書いてディスクへ確定する（fsync。新しく作ったフォルダも親フォルダごと確定。Windows ではフォルダ自体の確定はできないため、ファイルの確定まで）
- 直接 API（`executeCleanup`・`executePrune`）から呼んでも条件はゆるめられない：公開の要否と検査の種類は内部で決まり、渡された options は凍結した写しで扱い、最初と最後の確認で案件・場所・保管先・承認が同じであることを確かめる

## 品質

- 1920×1080／30fps／H.264 yuv420p（Remotion の JPEG コマは full range → `transcodeForDelivery` で BT.709 limited）／AAC 48kHz／-16 LUFS ±2・TP ≤ -1 dBTP（movie-trivia・claude-course と同じ横長の基準）
- 同じ人物は全カット同じ `look`（絵コンテ）・同じ `fixedPrompt` と参照画像（本番）。電話は左手・小物は右手など、脚本の動作と絵を合わせる
- 台詞のあるカットの長さは実際の音声から決まる（`pre`＋台詞＋`post`）。口の動き・波形・字幕はモーラの時刻から
- 生成映像は音を使わない（声は VOICEVOX のサウンドトラック）。S2V 用の `audio/lines/<shot>.wav` はカット全体の長さなので、生成映像の口はそのまま音と合う
- 全面の黒画面を2秒以上続けない（QC の黒画面判定。タイトルは背景をぼかして残す）
