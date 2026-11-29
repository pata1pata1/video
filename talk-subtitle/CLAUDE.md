# talk-subtitle

横長の人物トーク動画の、カット・字幕・書き出し・編集スタイル学習を安全に行う専用ツール。設計は **`docs/design.md`**（必ず先に読む）。

**このツールは横長動画専用**。縦型・正方形の元動画は `npm run analyze`（`phase1`）・`npm run reference -- analyze` がエラーで止める。縦型ショートは別のプロジェクトで扱う。

**制作の手順（決定版、2026-11-23）**：案件を始める前に **`docs/production-playbook.md`** を読み、その手順に従う。内容は、カットの境目を音量と聞き取りで確かめること、字幕の時刻を声のかたまりで合わせること、書き出しのチェック、公開版の完成形（画像の挿入・BGM・サムネ・タイトル）の知識。Mac と Windows で共通。

## 最重要ルール

- **制作中は元動画を変更・削除しない**（`projects/<id>/input/` の動画は読み取りのみ。移動・上書き・属性変更もしない）。削除してよいのは、公開後のcleanup（下記）でユーザーが承認したときだけ
- **いきなり自動でカットしない**。候補を出す → ユーザーが確認 → `input/decisions.json`（承認済み）→ 編集、の順
- 承認ファイル（`input/decisions.json`・`input/glossary.json`）は **CLI 経由で書く**（`npm run decide`・`npm run glossary`）。JSON を直接書き換えない
- ユーザーの明示的な指示が無い限り、候補を承認しない（「提案どおりでいい」と言われたら `--cut-suggested`）
- `projects/` は Git 管理外（元動画・音声・固有名詞を含むため）
- 最初から作り込まない。実動画で通して、良かった仕様を後から標準パターンとして固定する

## 環境（Windows、2026-10-09）

- remotion の共通基盤（`../../remotion/src/core/media`・`core/speech`・`core/render/nodeApi.mts`）を `src/engine.ts` から import している（remotion への入口はこの1か所。`src/render.ts` も engine.ts 経由）。コピーしない。Remotion の描画（字幕PNG）も `../../remotion/node_modules` を Node API で使う（自前でインストールしない。webpack のキャッシュも remotion 側）

## 環境（Mac）：FFmpeg（2026-11-10）

- Mac では cut・字幕の焼き込み・最終書き出し（render）など、共通 core の ffmpeg を使う工程は Homebrew の `ffmpeg@7`（`/opt/homebrew/opt/ffmpeg@7/bin/ffmpeg`）を使う。ffmpeg@7 7.1.5 で transcribe → cut --final → subtitles → subtitle-stills → render まで確認済み
- 使わないもの：PATH の Homebrew ffmpeg 9.x（`-filter_complex_script` が削除されている）、remotion 同梱の ffmpeg-static 6.0（`-enc_time_base demux` に未対応）
- 指定は各コマンドだけに付ける：`FFMPEG_PATH=/opt/homebrew/opt/ffmpeg@7/bin/ffmpeg npm run cut -- --project=<id> --final`（subtitles・subtitle-stills・subtitle-clip・render も同じ）。**`FFMPEG_PATH` を Mac 全体のグローバル環境変数にしない**（short-movie は引き続き PATH の ffmpeg を使う）
- Windows の ffmpeg 設定・挙動は変えない

## 共通remotionとの関係（2026-10-30決定、恒久方針）

- `../../remotion` は全動画プロジェクト共通の動画制作エンジン（`../../remotion/docs/video-platform-architecture.md` の13章・20章）。ffmpeg/ffprobe・音量・STT・Remotionの描画・project管理（lifecycle・cleanup）は core を使い、ここで新しく独自実装しない。remotion への入口は `src/engine.ts` だけ
- **Phase 5（2026-11-06 完了。旧処理は同じファイルの中で置き換え、旧コードは `307adb4`）で core に寄せたもの**：Remotion の bundle・静止画・文字幅の測定（`core/render`）、字幕の焼き込みの ffmpeg（`burnOverlayGraph`）、2パスの音量の2回目のフィルタ（`loudnormApplyFilter`）、BGM の混ぜと声の取り出し（`mixVoiceWithBgm`・`extractAudio`）、STT の実行（`core/speech/stt.ts`：whisper.cpp と faster-whisper の共通の入口）、lifecycle・cleanup（`core/projects`）。結果は `../../remotion/docs/migration/phase5-talk-subtitle.md`
  - ここに残す：何をいつどう出すか（字幕・フェード・明るさの filtergraph は `src/burn.ts`）、-14 LUFS の目標と最終書き出しの検証、BGM の選び方、faster-whisper の `.venv`・`python/fw_transcribe.py`（PyAV を読まない回避策）・モデルの場所（`src/stt.ts` の `fasterWhisperRuntime()` として core に渡す）、PyAV と prompt の確認・日本語のエラー
- **このツール固有として残す（安易に共通化しない）**：文字起こし後のカット候補・承認（`decisions.json`）・固有名詞辞書・quotes・字幕案と承認・焼き込みの判断・編集スタイルの学習（`style-data/`・reference）
- **type名**：正式名は **`talk-subtitle`**。新しい案件（2026-11-05〜）は `"type": "talk-subtitle"` で作る。既存の `project.json` にある `"type": "human-video-editor"` は旧名称（互換alias）で、書き換えない（talk-subtitle も remotion の core も読める）。案件の場所は今までどおり `projects/<id>/`（core は `talk-subtitle/projects/<id>/` として扱い、`project.json` の `id` を名前として読む）
- このツールは**横長専用**。縦型ショート（`../short-movie`）とは混ぜない
- 移行の基準データ（`talking-test-01` の字幕静止画など）は `../../remotion/docs/migration/phase0-baselines.md`。`review/subtitle-design/phase0-baseline/` はその元データ

## 公開後のcleanup（全動画プロジェクト共通、2026-10-30）

- video配下を完成動画の保存庫にしない。アップロードと再生確認が終わったら、その動画固有の制作物（`projects/<id>/` の元動画・音声・中間生成物・確認用動画・完成MP4・その案件の承認ファイルや固有名詞辞書など）を毎回削除する
- 手順（2026-11-26 改定、ユーザー指示）：**ユーザーが完成動画をフォルダから受け取った時点、または完成動画をアップロードした時点で、確認せずに `projects/<id>/` を削除する**（先に `style observe`。公開済みは `video:cleanup`、未公開は手で削除して `method: manual`。どちらも `../.cleanup-log.jsonl` に記録して報告。詳細は `../CLAUDE.md` の cleanup）
- コマンド（remotion で実行。2026-11-05〜）：`npm run video:mark-completed -- --type=talk-subtitle --project=<id>` → アップロードと再生確認の後 `npm run video:mark-published -- --type=talk-subtitle --project=<id> --url=<公開URL>` → `npm run video:cleanup -- --type=talk-subtitle --project=<id> --dry-run`（①一覧・②残るもの・fingerprint・`DELETABLE: YES`）→ `--confirm-delete=<id> --expect-fingerprint=<fingerprint>`。`projects/<id>/` ごと削除する。mark-completed で `locked: true` になり、talk-subtitle のコマンドは書き込まなくなる
- 残すもの：コード・`docs/`・`python/`・`remotion/`・共通辞書（`_shared/glossary.json`）・字幕プリセット（`_shared/subtitle-presets`）・学習データ（`style-data/`）・CLAUDE.md。学習に使う案件は、`npm run style -- observe` や reference の結果を `style-data/` に記録してから消す
- 共通の対象一覧は `../../remotion/docs/video-migration-plan.md` の「cleanupの対象」
- **回帰fixture（恒久、2026-11-06 Phase 7で決定）**：`talking-test-01` は共通エンジンの回帰確認に使う（最終全体ゲート `remotion/docs/migration/phase7/gate.sh`：字幕の静止画と layout）。**cleanupしない**（`remotion/src/core/projects/typeLayout.mts` の `regressionFixtures`。`video:cleanup` は拒否する）。残すのは元動画・文字起こし・字幕などの JSON・`intermediate/cut.mp4`（静止画の元）・`review/subtitle-design/phase0-baseline/`。作り直せる `output/final.mp4`・`intermediate/cut-preview.mp4` は2026-11-06に削除した（`npm run render`・`npm run cut` で作り直せる）
- この PC は **Smart App Control（アプリ制御）が有効**で、署名のない exe はブロックされる（`0xC0E90002`／"An Application Control policy has blocked this file"）
  - ffprobe：remotion 同梱版はブロックされる → winget の `Gyan.FFmpeg`（ユーザー領域）を入れ、ユーザー環境変数 **`FFPROBE_PATH`** で指定済み（新しく開いたターミナルから有効）
  - whisper.cpp と PyAV の DLL もブロックされる → **Windows の文字起こしは faster-whisper**（`.venv`、`python/fw_transcribe.py`、PyAV は読み込まない。docs/design.md の11章）。**Smart App Control の設定は変更しない・提案しない**
- 状態確認：`npm run doctor`

## コマンド（`--project=<動画ID>`）

| コマンド | 内容 |
|---|---|
| `npm run new -- --id=<id> [--kind=reference|evaluation]` | 案件を作る（上書きしない）。evaluation は reference と同じ形で、学習に使わず再現度を測る検証用（下記）。reference は別のソフトで編集した横長の動画の学習用（`input/reference/` の `source/` に元動画1本・`final/` に完成動画1本と任意の SRT・`assets/` に素材。前の形の直下 source.*・final.* も可） |
| `npm run phase1 -- --project=<id>` | 解析 → 文字起こし → 固有名詞 → カット候補 → review.html を順に実行（済んだ文字起こしは省略） |
| `npm run analyze` / `transcribe` / `terms` / `candidates` / `review` | 各工程を1つずつ |
| `npm run status -- --project=<id>` | 工程・未承認の件数・次にやること |
| `npm run decide -- --project=<id> …` | 承認（下記） |
| `npm run glossary -- add|update|remove|list|prompt …` | 固有名詞辞書 |
| `npm run transcribe -- --project=<id> [--backend=auto|whisper-cpp|faster-whisper] [--dry-run]` | 文字起こし（auto：Windows→faster-whisper、Mac→whisper.cpp） |
| `npm run cut -- --project=<id> [--dry-run] [--final]` | Phase 2：承認済みカットを適用（既定は軽量プレビュー intermediate/cut-preview.mp4、`--final` で intermediate/cut.mp4）＋ timemap.json。**未決定があれば止まる。`--final` はユーザーがプレビューを確認してから** |
| `npm run quotes -- add / list / decide / align --project=<id>` | 読み上げた投稿の本文（`input/quotes.json`）。投稿の表記が字幕の正解。違いは要確認として一覧（docs/design.md の13章） |
| `npm run subtitles -- draft / show / edit / import / approve --project=<id>` | Phase 3：字幕案（intermediate/subtitles.draft.json）と確認画面 review/subtitles.html。修正は input/subtitles.json。**焼き込みはユーザーの承認後**（docs/design.md の14章） |
| `npm run subtitles -- retime --project=<id> [--dry-run] [--show-all]` | **字幕の時刻を cut.mp4 の声に合わせ直す**（2026-11-23）。文字は変えない。声のかたまりごとに文字起こしし直して、字幕の始まりを声の出始め・息つぎに合わせる（Mac は whisper.cpp、Windows は faster-whisper。モデルの読み込みは1回）。声との対応が少ない字幕と「字幕に無い声」（言い直しの残りの手がかり）も出す。字幕を分けた・直した後に実行し、時刻が変わると承認は外れる。設定は `input/settings.json` の `retime`。docs/production-playbook.md の2章 |
| `npm run subtitle-stills -- --project=<id> [--cues=…] [--variant=<name>] [--out=<folder>]` | 字幕デザインの静止画・比較（review/subtitle-design/。docs/design.md の14.1） |
| `npm run subtitle-clip -- --project=<id> [--from=秒 --to=秒]` | 承認済み字幕を焼き込んだ 10〜15 秒の確認動画（review/subtitle-clip-*.mp4。14.2）。全編の書き出しではない |
| `npm run render -- --project=<id> [--force]` | 最終書き出し output/final.mp4（字幕の焼き込み・-14 LUFS・検証。14.3）。**字幕の承認と確認動画のチェックの後、ユーザーの指示で** |
| `npm run style -- observe / show --project=<id>` | 編集スタイルの学習 S1：案件の判断を `style-data/observations/<id>.json` に記録（観察だけ。何も適用しない。**横長の動画だけ**。docs/design.md の15章） |
| `npm run reference -- register / analyze / transcribe / reconstruct / all / show --project=<id>` | 学習 S2：reference 案件の元動画と完成動画（**どちらも横長**）を比べて、残した区間・削った区間を復元（intermediate/reconstruction.json）。すべて読み取りのみ。`register` は sha256 と素材の一覧の記録だけ（解析しない） |
| `npm run evaluate -- --project=<id> [--list] [--dry-run]`／`npm run evaluate -- summary` | 既定値の再現度の検証：元動画から今の既定値で候補をメモリ上だけで作り、完成動画から復元したユーザーのカットと比べる（適合率・再現率・時間の一致など）。案件のファイルは変えない。結果は `style-data/trials/<id>.json`（学習には使わない）。docs/design.md の15章「検証」 |
| `npm run setup-faster-whisper` | faster-whisper の環境（`.venv`）とモデルを用意（何度でも可） |
| `npm run typecheck` / `npm run lint` | 型チェック（remotion の TypeScript）／client JS・Python の構文チェック |

## 固有名詞を自然な文で渡されたとき

例：「今回の人物名は北岡大樹。読みは、きたおか だいき。専門用語は Claude Code と Remotion。」

1. 登録案を表で見せる（正式表記・種別・読み・別表記・誤認識されやすい形の案・案件／共通）
2. **読みが書かれていない漢字の名前は、推測で確定しない**。読みを質問するか、`--reading-unconfirmed` 付きで登録する
3. 確認が取れたら1語ずつ登録する：
   `npm run glossary -- add --project=<id> --surface=北岡大樹 --kind=person --reading="きたおか だいき" --source=user-instruction`
   英語の語：`--surface="Claude Code" --kind=term --reading="くろーど こーど"`（読みはかなで）
4. 「毎回使う」と言われた語は `--shared`
5. 文字起こしの後に辞書を変えたら `npm run terms`（prompt に反映するなら `npm run transcribe -- --force`。カット候補・承認は作り直しになる）

## チャットでの承認

| ユーザーの言い方 | コマンド |
|---|---|
| 「c3 と c7 は残す、それ以外はカット」 | `npm run decide -- --project=<id> --keep=c3,c7 --cut-rest` |
| 「提案どおりカット、確認のみの候補は保留」 | `--cut-suggested` |
| 「c4 は 12.3 秒から 13.1 秒だけ切る」 | `--range=c4:12.30-13.10` |
| 「t1 は採用、t2 はそのまま」 | `--accept-term=t1 --reject-term=t2` |
| 「t3 は Claude Code に直す」 | `--term-text=t3:Claude Code` |
| HTML で書き出した | `--import=<ダウンロードしたJSON>` |
| 一覧を見たい | `--show` |

迷う指示は実行前に、どの ID をどうするかを確認する。まず `--dry-run` で変更内容を見せてもよい。

## 学習した編集ルール（2026-11-04、既定値）

- カット候補の既定値は、reference 学習4本（`ref-landscape-001`〜`004`）から出したルール：文の区切りの間 約0.5秒・文の途中の間 約0.3秒・冒頭の撮り直しは最後のテイク・強いフィラーは原則削る・「なんか」は残す・言葉の重ね（でで・このこの）は最後の1回を残す。詳細は `docs/design.md` の6.1、根拠は `docs/landscape-edit-pattern.md`
- 間の候補は単語の隙間に加えて、**音量だけで見つけた1秒以上の無音**も出す（2026-11-23、an：文字起こしの時刻が無音に伸びて、31秒の無音や冒頭の無音を見落とした）。言い直しを削る範囲を決めるときも、文字起こしの時刻を信じず、音量（とつなぎ目の聞き取り）で境目を確かめる
- 短い言いかけ（6文字以内で「、」で終わる文）のあと2秒以上止まって別の言い方で続けるものは、言いかけを削る確認候補（review）にする（2026-11-23、an：「今回の、」…7秒…「こういった」をユーザーの指示で削った）
- 基本ルールとして使い、内容や話し方に合わせて柔軟に判断する（案件ごとに `input/settings.json` で変えられる）。**意味が変わりそうなカット・判断が難しい所は確認対象（review）にして、勝手に確定しない**
- **新しい動画での検証**：学習に使っていない動画は `--kind=evaluation` で作り、`npm run reference -- all` → `npm run evaluate -- summary`。evaluation 案件は `style observe` が止まり、学習データ（`style-data/observations/`）に入らない。検証のために、Claude が完成動画を見てから候補を直すことはしない（測るのはツールの自動候補）
- **横長トーク動画だけのルール**。ニュースショートなど別の編集スタイル（`../short-movie` など）には使わない

## 制作で足した機能（2026-11-05、talk-001）

- `npm run candidates -- --project=<id> --add-claude=<JSON>`：Claude の内容の提案（言い直し・言いかけ・繰り返し・脱線・その他）やユーザーの指示のカットを候補に追加（`proposedBy: "claude"`。承認は従来どおり `npm run decide`）
- `npm run subtitles -- edit … --start=秒 --end=秒`（字幕の時刻。カット後の秒）／`--before="文" --before-start=秒 --before-end=秒`（前に字幕を1つ追加＝分割や、文字起こしに無い声の字幕）
- 字幕の分割（2026-11-12、talk-002）：`npm run subtitles -- edit --cue=s001 --split="今日はね|動物虐待問題で|なんかもっと" [--times=s-e,…]`（何分割でも。時刻が無ければ文字数で按分）。確認画面の文字欄に「|」を入れて書き出し→import でも分割できる（同じ数なら前の時刻を引き継ぐ）。全体を分け直すときは `npm run subtitles -- edit-batch --file=<plan.json>`（`[{cue, split:[{text,start,end}]} | {cue, delete:true}]`。全部当ててから重なりを確かめ、だめなら書かない）。分けた字幕は `<id>`・`<id>.2`・`<id>.3` と表示される。1つずつの時刻・文字は `edit --cue=<id>.2 --start=秒 [--end=秒] [--text=…]`（1つ目は `--cue=<id>`）、部分だけ消すのは `--cue=<id>.2 --delete`（2026-11-26）
- `input/subtitle-style.json`：`layout.maxLines: 1`（必ず1行）・`layout.dropWords`（単独の「はい」「ね」などを字幕に出さない。音声は残す）・`transition`（`fadeInSeconds`・`fadeInFromOpacity`・`fadeOutSeconds`）
- `input/subtitle-style.json` の `band`（2026-11-29、v1127）：画面下に横幅いっぱいの帯（`{ "enabled": true, "color": "#000000", "opacity": 1, "heightRatio": 0.12 }`）。全編に出し、字幕は帯の中央。docs/design.md
- `input/settings.json` の `render.mosaic`（2026-11-29、v1127）：決まった範囲のモザイク `[{ "x", "y", "w", "h", "block" }]`（cut.mp4 のピクセル。全編。明るさの後・字幕の帯の前）。顔の範囲は10秒ごとのコマを並べて、頭がはみ出さないかを確かめてから決める
- `input/settings.json` の `render`：`brightness`（1.2＝20%明るく。字幕は変えない）・`bgmBelowVoiceDb`（BGM を声より何 LU 下げるか。既定 20）・`subtitleDelaySeconds`（字幕を全部ずらす秒）
- BGM：`input/bgm/` に1曲置くと、subtitle-clip・render が共通エンジンの `mixVoiceWithBgm` で声の下に混ぜる（繰り返し・フェード・話す間は下げる）。subtitle-clip も完成版と同じ -14 LUFS
- **話者ごとの字幕の色（2026-11-09、男女の対談）**：`input/subtitle-style.json` に `"speakers": { "男": { "strokeColor": "#000000" }, "女": { "strokeColor": "#FF69B4" } }`（文字色も変えるなら `color`）。割り当ては `npm run subtitles -- speaker --project=<id> --name=女 --cues=s002,s005-s009`（追加した字幕は `s003a`）／`--name=男 --rest`（まだ話者の無い字幕すべて）／`--clear --cues=…`。speakers がある案件は、全字幕に話者が付くまで approve できない。焼き込み・静止画・review/subtitles.html に反映
- **字幕に出さない語の追加（2026-11-09、live-talk）**：`layout.dropWords` に句読点付きで書いた語（`"その、"`）は、その句読点付きの形だけを消す（つなぎ言葉の「その、」は消し、「その人」は残す）。文字起こしで分かれたフィラー（え｜っと・う｜ーん）は、語の始まり（句読点・間の後）なら合わせて消す（全案件の字幕案に効く）。`layout.minCueChars: 2` で1文字だけの字幕を出さない（音声は残す）
- `_shared/subtitle-text-rules.json`：全動画共通の字幕の表記ルール（例：いただ→頂）。学習の記録（style observe）には当てない
- ユーザーの字幕と仕上げの見本は `_shared/project-template/`（`subtitle-style.json`：1行・はい／ね／うん／うーん／えっと／つなぎの「その、」「あ、」無し・1文字の字幕無し・字幕大きめ 0.077・半透明から表示、`settings.json`：明るさ1.2・字幕0.1秒遅らせ）。`npm run new` が新しい制作案件の `input/` にコピーする（reference・evaluation にはコピーしない）。長い字幕は言葉の区切りで短く分ける

## 未実装

Phase 4（テロップ・高度な補正・複数人）
