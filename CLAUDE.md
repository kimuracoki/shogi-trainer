# 将棋トレーナー

AI（やねうら王＋水匠5）と指しながら、一手ごとに判定と解説（Claude Code を裏で呼ぶ）を受ける macOS アプリ。対局を重ねるごとに棋風メモを書き直し、次の対局の解説に使う。Tauri 2（Rust）＋ React 19 ＋ TypeScript。

## コマンド

| 目的                                            | コマンド                                       |
| ----------------------------------------------- | ---------------------------------------------- |
| 最初に 1 回（エンジン取得）                     | `pnpm install && bash scripts/setup-engine.sh` |
| アプリを動かす                                  | `pnpm tauri dev`                               |
| 画面だけをブラウザで（エンジン・Claude は見本） | `pnpm dev` → http://localhost:1420             |
| 検査一式（CI と同じ）                           | `bash scripts/check.sh`                        |
| 本物のエンジンと Claude Code での結合テスト     | `pnpm test:integration`                        |
| 画面の撮影と axe                                | `pnpm dev` を起動したまま `pnpm ui-shots`      |
| 配布用の .app / .dmg                            | `pnpm tauri build`                             |

## 先に読む

- `docs/coaching.md` — 判定の境目、強さ、Claude への頼み方、終局後の流れ
- `docs/design.md` — 画面の組み立て、色、操作、撮影
- 画面を変えるときは `uiux` スキルを使う

## 構成

| 場所             | 中身                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------- |
| `src-tauri/src/` | 子プロセス（エンジン・Claude Code）の起動と出力の中継、データフォルダへの読み書き     |
| `src/lib/usi/`   | USI の解析とエンジンの制御                                                            |
| `src/lib/shogi/` | 判定・合法手・戦型・相手の手の選び方・表記（画面や保存に依存させない。hook で止める） |
| `src/lib/coach/` | Claude Code の呼び出しと指示文                                                        |
| `src/lib/data/`  | 保存の形（`types.ts`）と読み書き                                                      |
| `src/lib/mock/`  | ブラウザで開いたときの見本のエンジンと Claude                                         |
| `src/features/`  | 画面（対局・振り返り・記録・設定・盤）                                                |

## この製品で守ること

- 将棋の判断（どの手が良いか、どう進むか）は Claude にさせない。エンジンの結果を渡し、言葉にすることだけを頼む
- Claude Code は `--setting-sources ""` `--tools ""` `--strict-mcp-config` で、本人の設定・道具を読まない素の状態で呼ぶ（`src-tauri/src/lib.rs` の `coach_run`）
- `engine/` の中身（エンジンの実行ファイル）はリポジトリに入れない。水匠5 の再配布条件を確かめていないため
- 保存ファイルは外との境界。壊れていたら推測で埋めず、はっきり失敗させる（`src/lib/data/repository.ts`）

## どこを変えたら、どの文書を直すか

| 変えたもの                                         | 直す文書               |
| -------------------------------------------------- | ---------------------- |
| 判定の境目、強さの表、読む量、モデル、指示文の方針 | `docs/coaching.md`     |
| 色、画面の組み立て、操作                           | `docs/design.md`       |
| コマンド、構成                                     | この文書と `README.md` |
