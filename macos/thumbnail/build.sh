#!/bin/bash
set -euo pipefail
source_dir="$(cd "$(dirname "$0")" && pwd)"
xcrun --sdk macosx clang -O2 -fobjc-arc -target "${1:?architecture}-apple-macos11.0" \
  -framework Foundation -framework QuickLookThumbnailing -framework CoreGraphics -framework ImageIO \
  "$source_dir/main.m" -o "${2:?output path}"
