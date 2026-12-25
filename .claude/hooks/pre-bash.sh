#!/usr/bin/env bash
# Bash 実行前のガード。exit 2 で止め、stderr が Claude に返る。
CMD=$(jq -r '.tool_input.command // empty')

if grep -qE '(^|[[:space:];&|(])(npm|yarn)[[:space:]]+(install|i|add|remove|rm|run|exec|test|ci|update|up)([[:space:]]|$)' <<<"$CMD"; then
  echo 'このリポジトリは pnpm 専用。npm / yarn を pnpm に置き換える' >&2
  exit 2
fi

if grep -qE '(cat|less|head|tail|bat)[[:space:]]+[^|;&]*\.env([[:space:]]|$)' <<<"$CMD"; then
  echo '.env の中身は表示しない' >&2
  exit 2
fi

if grep -qE 'git[[:space:]]+(push[[:space:]].*(--force|-f)([[:space:]]|$)|reset[[:space:]]+--hard|clean[[:space:]]+-[a-zA-Z]*f)' <<<"$CMD"; then
  echo '強制 push / reset --hard / clean -f は実行しない。必要なら本人に頼む' >&2
  exit 2
fi

# エンジンは配布条件を確かめていないので、公開リポジトリに入れない
if grep -qE 'git[[:space:]]+add[[:space:]].*(-f|--force).*engine/' <<<"$CMD"; then
  echo 'engine/ の中身はリポジトリに入れない（scripts/setup-engine.sh で取る）' >&2
  exit 2
fi
exit 0
