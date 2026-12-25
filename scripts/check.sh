#!/usr/bin/env bash
# 品質ゲート一式（CI と同じ）。push・作業完了の前に通す。
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1

FAILED=()
run() {
  local name="$1"; shift
  printf '\n=== %s ===\n' "$name"
  if "$@"; then printf '✅ %s\n' "$name"; else printf '❌ %s\n' "$name"; FAILED+=("$name"); fi
}

run "整形と lint（画面）" pnpm -s biome check .
run "型" pnpm -s typecheck
run "テスト（画面）" pnpm -s test
run "ビルド（画面）" pnpm -s vite build --logLevel warn
run "整形（Rust）" cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
run "lint（Rust）" cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
run "テスト（Rust）" cargo test --manifest-path src-tauri/Cargo.toml --quiet

printf '\n----------------------------------------\n'
if [ ${#FAILED[@]} -eq 0 ]; then echo "✅ 品質ゲート 全項目クリア"; exit 0; fi
echo "❌ 失敗 ${#FAILED[@]} 件:"; printf '  - %s\n' "${FAILED[@]}"
exit 1
