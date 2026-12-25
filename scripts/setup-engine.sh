#!/usr/bin/env bash
# 将棋エンジン（やねうら王 + 水匠5 の評価関数を埋め込んだ Apple Silicon 版）を engine/ に取ってくる。
# 配布元: mizar/YaneuraOu のリリース（やねうら王は GPLv3。水匠5 の再配布条件は確かめていないので、
# このリポジトリには入れず、使う人が配布元から取る）。
set -euo pipefail
cd "$(dirname "$0")/.."

URL="https://github.com/mizar/YaneuraOu/releases/download/v7.6.3/Suisho5-YaneuraOu-v7.6.3-macos.tar.xz"
SHA256="5a5f521c37f840c12035604ddf6909e4e5b3b42d4bc32f452f4c8d9bc7c6c291"
BINARY="Suisho5_YaneuraOu-macos11-clang++-tournament-applem1"

if [ -x "engine/$BINARY" ]; then
  echo "engine/$BINARY は取得済みです"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
echo "取得しています: $URL"
curl -fL --progress-bar -o "$work/engine.tar.xz" "$URL"
echo "$SHA256  $work/engine.tar.xz" | shasum -a 256 -c -
tar -xf "$work/engine.tar.xz" -C "$work" "$BINARY" Copying.txt
mkdir -p engine
mv "$work/$BINARY" "engine/$BINARY"
mv "$work/Copying.txt" engine/Copying.txt
chmod +x "engine/$BINARY"
echo "engine/$BINARY を置きました"
