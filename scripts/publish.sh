#!/usr/bin/env bash
# Publish nova_flow to the prefix.dev mojo-force channel.
# Requires PREFIX_API_KEY in the environment.
set -euo pipefail
cd "$(dirname "$0")/.."

CHANNEL="mojo-force"
# Must use sort -V: lexical sorting ranks 0.9.0 above 0.10.0.
PKG="$(find output -name '*.conda' | sort -V | tail -1)"
if [ -z "$PKG" ]; then
  echo "no package found under output/; run: pixi run build" >&2
  exit 1
fi

echo "uploading: $PKG -> $CHANNEL"
rattler-build upload prefix --channel "$CHANNEL" "$PKG"
echo "done"
