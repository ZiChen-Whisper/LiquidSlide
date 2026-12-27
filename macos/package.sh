#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
bundle="$stage/LiquidSlide-Mac"
mkdir -p "$bundle/licenses" "$bundle/companion" release-output
cp macos/companion/stop-old.js "$bundle/companion/"
for page in mac.html mac-commands.html mac-dialog.html companion.html; do
  [[ -s "dist-mac/$page" ]] || { echo "缺少 dist-mac/$page，请先运行 npm run build:mac。" >&2; exit 1; }
done
ditto dist-mac "$bundle/site"
node macos/verify-preview.mjs "$bundle/site/assets/preview-background.webp"
# Decode the shipped bytes before signing.
sips -s format png "$bundle/site/assets/preview-background.webp" --out "$stage/preview.png" >/dev/null
test -s "$stage/preview.png"
bash macos/companion/build.sh "$bundle/LiquidSlide.app"
if [[ -n "${LIQUIDSLIDE_NOTARY_PROFILE:-}" ]]; then
  [[ -n "${LIQUIDSLIDE_SIGN_IDENTITY:-}" && "$LIQUIDSLIDE_SIGN_IDENTITY" != "-" ]] || { echo "公证构建需要 Developer ID Application 签名。"; exit 1; }
  ditto -c -k --keepParent "$bundle/LiquidSlide.app" "$stage/notarize.zip"
  xcrun notarytool submit "$stage/notarize.zip" --keychain-profile "$LIQUIDSLIDE_NOTARY_PROFILE" --wait
  xcrun stapler staple "$bundle/LiquidSlide.app"
  xcrun stapler validate "$bundle/LiquidSlide.app"
  spctl -a -t execute "$bundle/LiquidSlide.app"
fi
cp macos/{Install.command,Uninstall.command,trust-localhost.sh,remove-certificate.sh,manifest.xml,manifest-template.xml,serve.mjs,runtime-update.mjs,ribbon.mjs,service-api.mjs,panel-broker.mjs,wakeup.mjs,panel-window.mjs,native-service.mjs,native-ribbon.mjs,LiquidSlide-Mac.pptx} "$bundle/"
# PowerPoint resolves the sideload reference by ID and version on first open.
node --input-type=module - "$bundle/LiquidSlide-Mac.pptx" "$bundle/manifest-template.xml" "$bundle/manifest.xml" <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
const [file, manifestPath, staticManifestPath] = process.argv.slice(2);
const manifest = readFileSync(manifestPath, "utf8");
const id = manifest.match(/<Id>([^<]+)<\/Id>/)?.[1];
const version = manifest.match(/<Version>([\d.]+)<\/Version>/)?.[1];
const staticManifest = readFileSync(staticManifestPath, "utf8");
if (!id || !version || !staticManifest.includes("<Id>" + id + "</Id>") || !staticManifest.includes("<Version>" + version + "</Version>")) {
  throw Error("The packaged manifest and installed manifest template must identify the same release.");
}
const parts = unzipSync(readFileSync(file));
const extension = "ppt/webextensions/webextension1.xml";
const xml = strFromU8(parts[extension]);
const reference = xml.match(/<we:reference\b[^>]+\/>/)?.[0];
if (!reference?.includes('id="' + id + '"') || !/ version="[\d.]+"/.test(reference)) {
  throw Error("The example must reference the packaged LiquidSlide add-in.");
}
parts[extension] = strToU8(xml.replace(reference, reference.replace(/ version="[\d.]+"/, ' version="' + version + '"')));
// Ask PowerPoint to activate the sample document's shared runtime on first open.
const bound = strFromU8(parts[extension]);
parts[extension] = strToU8(bound.replace("<we:properties/>", '<we:properties><we:property name="Office.AutoShowTaskpaneWithDocument" value="true"/></we:properties>'));
if (!strFromU8(parts["ppt/webextensions/taskpanes.xml"]).includes('visibility="1"')) {
  throw Error("The example must open its add-in pane on first use.");
}
writeFileSync(file, zipSync(parts));
NODE
ditto macos/native "$bundle/native"
cp docs/MAC.md "$bundle/README.md"
cp licenses/Lucide-LICENSE.txt "$bundle/licenses/"
cp LICENSE THIRD_PARTY_NOTICES.md "$bundle/"
cp installer/licenses/{LiquidDOM*,React*,Scheduler*,CssLoader*,StyleLoader*}.txt "$bundle/licenses/"
cp node_modules/@pptx-studio/geometry/LICENSE "$bundle/licenses/PPTX-Studio-Geometry-LICENSE.txt"
cp node_modules/@pptx-studio/geometry/NOTICE "$bundle/licenses/PPTX-Studio-Geometry-NOTICE.txt"
cp node_modules/fflate/LICENSE "$bundle/licenses/fflate-LICENSE.txt"
ditto -c -k --norsrc --noextattr --noacl --keepParent "$bundle" "$stage/package.zip"
unzip -tq "$stage/package.zip" >/dev/null
name="LiquidSlide-Mac-$version.zip"
cp "$stage/package.zip" "$stage/versioned.zip"
mv "$stage/versioned.zip" "release-output/$name"
mv "$stage/package.zip" release-output/LiquidSlide-Mac.zip
(cd release-output && shasum -a 256 "$name" > "$name.sha256")
