#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
bundle="$stage/LiquidSlide-Mac"
mkdir -p "$bundle/licenses" release-output
ditto dist-mac "$bundle/site"
cp macos/{Install.command,Uninstall.command,trust-localhost.sh,remove-certificate.sh,manifest.xml,manifest-template.xml,serve.mjs,ribbon.mjs,service-api.mjs,native-service.mjs,native-ribbon.mjs,LiquidSlide-Mac.pptx} "$bundle/"
ditto macos/native "$bundle/native"
cp docs/MAC.md "$bundle/README.md"
cp LICENSE THIRD_PARTY_NOTICES.md "$bundle/"
cp installer/licenses/{LiquidDOM*,React*,Scheduler*,CssLoader*,StyleLoader*}.txt "$bundle/licenses/"
cp node_modules/fflate/LICENSE "$bundle/licenses/fflate-LICENSE.txt"
ditto -c -k --norsrc --noextattr --noacl --keepParent "$bundle" "$stage/package.zip"
mv "$stage/package.zip" release-output/LiquidSlide-Mac.zip
