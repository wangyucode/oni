#!/usr/bin/env bash
set -euo pipefail

if (( $# != 0 )); then
  echo "Usage: sync-v3-cache.sh" >&2
  exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cache="$root/.cache/oni-v3"
mkdir -p "$cache/entry" "$cache/images"
rsync -av --delete root@wycode.cn:/root/docker/rust/data/yml/entry/ "$cache/entry/"
rsync -av --delete root@wycode.cn:/root/docker/www/upload/oni/v3/images/ "$cache/images/"
