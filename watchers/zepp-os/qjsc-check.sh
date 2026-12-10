#!/usr/bin/env bash
# Compiles the built bundles with zeus-cli's own QuickJS compiler, the step `zeus preview`
# runs and `zeus build` skips. @zeppos/zml 0.0.50 passed the build and broke the preview:
# QuickJS 2020-07-05 rejects a class field named `set` ("SyntaxError: invalid property name").
set -euo pipefail
cd "$(dirname "$0")"
zab=$(find dist -maxdepth 1 -name '*.zab' -print | sort | tail -n 1)
[ -n "$zab" ] || { echo "qjsc-check: no dist/*.zab, run npm run build first" >&2; exit 1; }
zeus_dir=$(dirname "$(readlink -f "$(command -v zeus)")")/..
qjsc=$(find "$zeus_dir/node_modules/@zeppos" -path '*qjsc-*/bin/qjsc' -print | head -n 1)
[ -x "$qjsc" ] || { echo "qjsc-check: qjsc not found under $zeus_dir" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# The .zab keeps the bundled sources in .ip-package (a zip inside the zip).
unzip -q -o "$zab" .ip-package -d "$tmp"
unzip -q -o "$tmp/.ip-package" -d "$tmp/src"
files=("$tmp"/src/app.js "$tmp"/src/page/*.js "$tmp"/src/app-service/*.js "$tmp"/src/app-side/*.js "$tmp"/src/shared/*.js)
# The bundles still import @zos/* and ../shared, which only the watch resolves: drop those lines
# so qjsc checks each file's own syntax instead of failing on "could not load module".
sed -i -E "/^import .* from '[^']+';?$/d" "${files[@]}"
failed=0
for f in "${files[@]}"; do
  [ -f "$f" ] || { echo "qjsc-check: missing ${f#"$tmp"/src/}" >&2; failed=1; continue; }
  if ! "$qjsc" -m -c -o "$tmp/out.c" "$f" 2>"$tmp/err"; then
    echo "qjsc-check: ${f#"$tmp"/src/}: $(head -n 2 "$tmp/err" | tr '\n' ' ')" >&2
    failed=1
  fi
done
[ "$failed" = 0 ] && echo "qjsc-check: ${#files[@]} bundles compile"
exit "$failed"
