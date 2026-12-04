#!/usr/bin/env bash
set -euo pipefail

options=-avzn
case "${1:-}" in
  '') [[ $# == 0 ]] || exit 2 ;;
  --apply)
    [[ $# == 1 ]] || exit 2
    options=-avz
    ;;
  *) echo "Usage: deploy-v4.sh [--apply]" >&2; exit 2 ;;
esac

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
dist="$root/dist-v4"
host=root@wycode.cn
target=/root/docker/www/upload/oni/v4

if [[ ! -f "$dist/wiki/manifest.json" || ! -d "$dist/images" ]]; then
  echo "Build the V4 wiki and optimize its images before deploying." >&2
  exit 1
fi
node "$root/scripts/wiki-pipeline/validate-v4.mjs" --require-images

calculator_files=(
  calculator/nodes.json
  calculator/geyser.json
  calculator/layering.json
  calculator/rocket.json
  calculator/thermal.json
)
(cd "$dist" && node -e '
  const { readFileSync } = require("node:fs");
  for (const file of process.argv.slice(1)) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (data?.schemaVersion !== 4 || !data.buildVersion) {
      throw new Error("Invalid V4 calculator data: " + file);
    }
  }
' "${calculator_files[@]}")

if [[ $options == -avz ]]; then
  ssh "$host" mkdir -p "$target"
fi

# Keep files still referenced by clients with a cached V4 index.
(cd "$dist" && rsync "$options" --relative images/ wiki/ "${calculator_files[@]}" "$host:$target/")
