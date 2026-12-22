# video（動画制作プロジェクトの置き場所）

`Projects/video` の下には動画タイプごとのフォルダ（character-news・movie-trivia・short-movie・claude-course・talk-subtitle・ai-drama〈2026-12-15 追加、横長の会話劇。`ai-drama/CLAUDE.md`〉・ai-drama-short〈2026-12-16 追加、縦型 9:16 の会話劇・連続ドラマ。`ai-drama-short/CLAUDE.md`〉）がある。GitHub：`pata1pata1/video`。

## 恒久方針：共通remotionを必ず使う（2026-10-30）

- この下の動画制作プロジェクトは、今あるものも今後作るもの（新しい動画ジャンル・動画制作ツール・YouTube動画タイプ・ショート動画タイプなど、すべて）も、**`../remotion`（`C:\Users\info\Projects\remotion`）の共通動画制作エンジンを必ず使う**。「使うかどうか」は検討せず、使う前提で設計する
- VOICEVOX・WAV処理・FFmpeg／ffprobe・音量処理・字幕・Pexels等の素材取得・出典管理・project管理・cleanup・render基盤・STTは、プロジェクトごとに独自実装しない（remotionの`src/core/`を使い、足りなければそちらに追加する）
- `video/<type>/`に置くのは、そのタイプだけに必要な台本形式・デザイン・レイアウト・編集ロジック・学習ロジック・固有ルールだけ
- **新しい動画プロジェクトを作る前に、`../remotion/docs/video-platform-architecture.md`の14章「video配下に新しい動画プロジェクトを作るときのチェック項目」をすべて確認する**
- 詳細：同文書の13章。既存5プロジェクトの移行計画：`../remotion/docs/video-migration-plan.md`（移行が終わるまでは各プロジェクトの今の手順で制作するが、共通処理を新しく独自実装しない）
- 縦型ショート（`short-movie`）と横長の動画タイプは混ぜない

## cleanup（全プロジェクト共通、2026-10-30）

- video配下を完成動画の保存庫にしない。アップロードと再生確認が終わったら、その動画固有の制作物（元動画・専用の画像／映像／音声／BGM・SE・中間生成物・キャッシュ・連番・一時ファイル・完成MP4・専用の出典台帳・投稿メモ等）を毎回削除する
- 手順（2026-11-20 改定、ユーザー指示）：**公開と再生の確認が済んだら、人の追加指示を待たずに既存の `video:cleanup` で自動削除する**。条件は全部そろうこと：①アップロード成功と公開記録（content-ops の campaign に video ID・URL・公開日時、`co production snapshot` 済み、`video:mark-published` 済み）②公開先で再生できる（YouTube なら public・処理完了・ログインなしで見られる）③`video:cleanup --dry-run` で削除対象の一覧・残るもの・`DELETABLE: YES`（共通ファイル・他案件・fixture・リンクなし）を確認 → ④その fingerprint で `--confirm-delete=<id> --expect-fingerprint=` → ⑤結果を報告・記録（`.cleanup-log.jsonl` と campaign）。1つでも満たさない・想定外のファイルがあるときは消さずに報告する。`video:cleanup` を使えない手作業の4段階（移行前のタイプ・short-movie の `productions/`）は、従来どおりユーザー確認の後に削除する **【2026-11-22 改定（ユーザー指示）】完成MP4は当面保持する。自動で行うのは content-ops の `production post-publish`（ops/run-cycle.sh）からの remotion `video:prune`（中間ファイルだけ。`workspaces/<ws>/cleanup-policy.json` が有効な workspace だけ）。完成MP4ごと消す `video:cleanup` は自動では使わず、ユーザーの指示があるときだけ（この行の「人の追加指示を待たずに video:cleanup で自動削除」は停止）**
- **【2026-11-26 改定（ユーザー指示。上の行の2つの方針より優先）】作業が終わったら、その動画の関連物は確認せずに削除する。** 削除するのは、次のどちらかが起きた時点：①ユーザーが完成動画をフォルダから受け取った（完成MP4がフォルダから無くなった、または「受け取った」と言われた）②完成動画をアップロードした（公開の URL をもらった）。このときユーザーに確認せず、その動画固有の制作物（元動画・中間生成物・完成MP4を含む案件フォルダ）を削除し、`.cleanup-log.jsonl` に記録してから報告する
  - 消す前に：受け取り済みかアップロード済みかを確かめる（どちらでもなく、完成MP4が唯一のコピーとして残っているなら消さずに報告）。学習するタイプは学習データに記録する（talk-subtitle は `style observe`）。公開したものは `video:mark-published` で記録する
  - 方法：公開済みは `video:cleanup --dry-run` → `--confirm-delete=<id> --expect-fingerprint=<fingerprint>`（確認の質問はしない）。未公開（素材として受け取っただけ）や `video:cleanup` を使えないものは手で削除し、`method: manual` で記録する
  - 消さないもの：回帰fixture・共通コード・テンプレート・学習データ・共通素材・ほかの案件。想定外のファイルがあれば消さずに報告する
  - **例外：ai-drama・ai-drama-short（2026-12-16 ユーザー指示。ai-drama-short も同じ規則。保管先は `.audit/ai-drama-short/<name>/`、prune の対象に `intermediate/upscaled`・`safe-preview` を含む。詳細は `ai-drama-short/CLAUDE.md`）**：この「確認せずに削除」は ai-drama に当てはめない。ai-drama の `video:cleanup` は**ユーザーの明示的な承認が必須**（dry-run の FINGERPRINT に紐付けて `--record-approval` で記録してから）。削除の前に監査記録（費用台帳・承認・生成ジョブの履歴・実行済みマーカー・出典台帳・project.json）が `<VIDEO_PROJECTS_ROOT>/.audit/ai-drama/<name>/` に SHA-256 照合つきで保管され、支払い未確定のジョブ・実行中のロックがあれば削除を拒否する。`.audit/` は無期限で保持し、自動では消さず、GitHub に上げない。未公開の ai-drama を手で消すことはせず、必要なら先に `video:audit-archive` で保管してユーザーの承認を得る。中間ファイルの `video:prune` は ai-drama だけ completed なら未公開でも可。ただし ai-drama の prune も**ユーザーの明示的な承認が必須**（cleanup とは別の prune 用の承認を `--record-approval` で記録し、`--expect-fingerprint` 必須。content-ops の自動 prune の対象外）。保管先を変えるときも、プロジェクト・タイプフォルダの外で、Git では ignore された場所に限る。詳細は `ai-drama/CLAUDE.md` の「cleanup・prune と監査記録」
- 残すもの：共通エンジン・各タイプの共通コード・テンプレート・pattern・STYLE.md・CLAUDE.md・共通素材・共通設定・共通辞書・学習ロジックと学習データ・次回以降も使う設計とルール
- 対象一覧の詳細：`../remotion/docs/video-migration-plan.md`の「cleanupの対象」
- 回帰fixture（恒久、2026-11-06）：`character-news/youtube-test-05`・`movie-trivia/mt-engine-test`・`short-movie/sm-engine-test`・`talk-subtitle/projects/talking-test-01`・claude-courseの軽量基準（free-trial・sales-intro）。共通エンジンの回帰確認に使うのでcleanupしない（`video:cleanup`は拒否）。mt・smは公開しない。作り直せる大きなMP4・連番・intermediate・キャッシュは理由なく残さない（`../remotion/docs/video-migration-plan.md`の「回帰fixture」）

## 両司令塔の共通ルール（content-ops・video-director、2026-12-18 ユーザー承認）

video と remotion は、**content-ops**（6セットの継続運営、`../content-ops`）と **video-director**（ユーザーの個別依頼の制作・納品、`../video-director`）の2つの独立した司令塔が共有する制作基盤。どちらのセッションも次を守る。担当の分け方は各司令塔の CLAUDE.md（ユーザーが担当を明示したらそれが優先。担当外の作業も明示の指示があれば可）。

- **一括ステージングをしない**：`git add -A`・`git add .`・`git commit -a` は使わない。自分が変更したファイルだけをパスを指定して add・commit する（commit の前に `git status` と `git diff --cached --stat` で確かめる）
- **他のセッションの未コミットの変更を守る**：自分が変えていないファイルの変更・削除を、戻さない（`git checkout -- <file>`・`git restore`・`git stash`・`git reset --hard`・`git clean`）・消さない・自分の commit に含めない。迷ったら触らずにユーザーに報告する
- **push の前にリモートを確かめる**：`git fetch` して、リモートに自分の知らない commit があれば取り込んでから push する。force push はしない
- **制作中のファイルを上書きしない**：相手の案件（content-ops の campaign の制作フォルダ、video-director の `vd-` で始まる案件）を無断で変更・削除・prune・cleanup しない
- **movie-trivia の共有 src の切り替え**（`node scripts/mt.mjs new|switch` は `movie-trivia/src/current*.ts` を書き換える）：切り替える前に `src/current.ts` が今どの案件を指しているか、その案件が制作中（未コミット・書き出し中）でないかを確かめる。別の司令塔の案件が制作中なら切り替えない。切り替えたら自分の作業記録（content-ops は work-log、video-director は `vd log`）に残し、書き出しが終わるまで他方は切り替えない
- **共通コード**（remotion の core、各タイプの共有 src・テンプレート・pattern・STYLE.md・CLAUDE.md）を変えるときは、両方の司令塔の手順と既存の案件への影響を確かめ、既存の動作を変えない形を基本にする。一方が追加した共通機能を、もう一方の自動運用に組み込むのは動作確認とユーザーの承認のあと
- **video-director の YouTube と公開後の削除**（2026-12-22 ユーザー承認）：video-director は content-ops の YouTube の部品（campaign に依存しない層）と workspace の設定・token を読み込んで、単発の動画を指定のチャンネルへ**非公開**でアップロードし、公開確認をする（content-ops の campaign・台帳・自動運用には書かない）。公開後の `vd-` 案件の削除は remotion の `video:cleanup` と同じ core を使う（`vd cleanup`。ai-drama・ai-drama-short は今の監査保管と個別承認のまま）。詳細は `../video-director/CLAUDE.md`
- **秘密情報を記録しない**：API キー・token・支払い情報を、CLAUDE.md・文書・作業記録・案件ファイル・commit に書かない
- **支払いが確定していない生成ジョブがあるあいだは、関係する有料の生成を止める**：どちらの司令塔からも、同じ provider・同じ種類（例：Kling・口合わせ）の有料の生成を実行しない。そのジョブの記録（生成台帳・監査記録）は消さずに残し、課金状態が確かめられるまで再送・再試行しない（`ai-drama-short/vd-lipsync-ja-test` のジョブ 01a28347 は 2026-12-18 にユーザーが fal の Credits で確かめ、生成台帳に billing-checked を記録済み。おそらく課金なしだが個別の請求は未確定のため、見積もり $0.07 は予算に数えたまま。今、未確定のジョブは無い。新たに出たら `generate status` の「unsettled」で確かめる）

## Git

- commit・pushはユーザーの明示的な許可があるときだけ
