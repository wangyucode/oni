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
if [[ $options == -avz ]]; then
  ssh "$host" mkdir -p "$target/wiki" "$target/images"
fi

# The relative paths scope --delete to the two generated trees, even if
# the remote V4 parent does not exist yet during a first dry run.
(cd "$dist" && rsync "$options" --delete --relative wiki/ images/ "$host:$target/")
