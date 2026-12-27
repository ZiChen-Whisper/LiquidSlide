#!/bin/bash
set -euo pipefail
source_dir="$(cd "$(dirname "$0")" && pwd)"
target=${1:?请指定生成 LiquidSlide.app 的路径}
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
contents="$stage/LiquidSlide.app/Contents"
mkdir -p "$contents/Helpers" "$contents/MacOS" "$contents/Resources"
cp "$source_dir/Info.plist" "$contents/"
cp "$source_dir/Brand.icns" "$source_dir/window.applescript" "$contents/Resources/"
cp "$source_dir"/Swatches/{clear,white,black,frost}.webp "$contents/Resources/"
mkdir -p "$contents/Resources/Glyphs"
cp "$source_dir"/../ribbon-glyphs/*.svg "$contents/Resources/Glyphs/"
sdk=$(xcrun --sdk macosx --show-sdk-path)
for cpu in arm64 x86_64; do
  bash "$source_dir/../thumbnail/build.sh" "$cpu" "$stage/thumbnail-$cpu"
  xcrun --sdk macosx swiftc -O -sdk "$sdk" -target "$cpu-apple-macos26.0" \
    "$source_dir"/*.swift -o "$stage/$cpu"
done
xcrun lipo -create "$stage/arm64" "$stage/x86_64" -output "$contents/MacOS/LiquidSlide"
identity=${LIQUIDSLIDE_SIGN_IDENTITY:--}
sign_options=(--force --sign "$identity" --entitlements "$source_dir/Entitlements.plist")
if [[ "$identity" != - ]]; then sign_options+=(--options runtime --timestamp); fi
helper="$contents/Helpers/LiquidSlideThumbnail"
xcrun lipo -create "$stage/thumbnail-arm64" "$stage/thumbnail-x86_64" -output "$helper"
helper_options=(--force --sign "$identity")
if [[ "$identity" != "-" ]]; then helper_options+=(--options runtime --timestamp); fi
codesign "${helper_options[@]}" "$helper"
codesign "${sign_options[@]}" "$stage/LiquidSlide.app"
codesign --verify --strict --all-architectures "$stage/LiquidSlide.app"
[[ ! -e "$target" ]] || { echo "目标已存在：$target" >&2; exit 1; }
mkdir -p "$(dirname "$target")"
ditto "$stage/LiquidSlide.app" "$target"
