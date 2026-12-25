#!/usr/bin/env bash
# Write / Edit の後: 整形し、機械的に分かる違反を Claude に返す（exit 2 = 直させる）。
FILE=$(jq -r '.tool_input.file_path // empty')
[ -f "$FILE" ] || exit 0
ROOT="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
REL="${FILE#"$ROOT"/}"
case "$REL" in node_modules/* | dist/* | src-tauri/target/*) exit 0 ;; esac

case "$REL" in
  *.ts | *.tsx | *.mjs | *.css | *.json)
    "$ROOT/node_modules/.bin/biome" check --write --log-level=none "$FILE" >/dev/null 2>&1 ;;
  *.rs)
    rustfmt --edition 2024 "$FILE" 2>/dev/null ;;
esac

HITS=$(grep -nE '(sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AIza[A-Za-z0-9_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)' "$FILE" | cut -d: -f1)
if [ -n "$HITS" ]; then
  echo "$REL に秘密情報らしい文字列がある（行: $(tr '\n' ' ' <<<"$HITS")）。環境変数に移す" >&2
  exit 2
fi

# 将棋の判断（lib/shogi・lib/usi）は画面や保存に依存させない
case "$REL" in
  src/lib/shogi/* | src/lib/usi/protocol.ts)
    if grep -nE "from \"(react|zustand|@tauri-apps|\.\./bridge|\.\./data)" "$FILE" >/dev/null; then
      echo "$REL は将棋の判断だけを持つ。画面・Tauri・保存を読み込まない" >&2
      exit 2
    fi ;;
esac
exit 0
