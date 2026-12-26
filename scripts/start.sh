#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
dsh_bin="${PIXELOOP_DSH:-/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh}"
test -x "$dsh_bin" || { echo "未找到 DeepSeek Harness CLI，设 PIXELOOP_DSH 为其可执行文件。"; exit 1; }
export PIXELOOP_DATA="${PIXELOOP_DATA:-$PWD/.pixeloop}"
export PIXELOOP_PORT="${PIXELOOP_PORT:-4381}"
mkdir -p "$PIXELOOP_DATA"
export DSH_HOME="${PIXELOOP_DSH_HOME:-$PIXELOOP_DATA/dsh-profile}"
profile_name="${PIXELOOP_PROFILE:-pixeloop}"
if ! test -f "$DSH_HOME/profiles/$profile_name/package.json"; then
  "$dsh_bin" "$profile_name" --from-default-profile web --help >/dev/null
fi
profile_patch="$PIXELOOP_DATA/pixeloop-host-patch.yml"
printf -- '- insert:\n    - id: pixeloop\n      name: "%s/runtime/plugin.mjs"\n' "$project_dir" > "$profile_patch"
exec "$dsh_bin" "$profile_name" --patch "$profile_patch" --no-open --port "${PIXELOOP_DSH_PORT:-4391}"
