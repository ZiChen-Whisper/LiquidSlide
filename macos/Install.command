#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
appdir="$HOME/Library/Application Support/LiquidSlide"
agent=org.liquidslide.powerpoint
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$agent.plist"
wef="$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef"
site=site
[[ -f "$site/mac.html" ]] || site=../dist-mac
[[ -f "$site/mac.html" ]] || { echo '请先在项目目录运行 npm ci 和 npm run build:mac。'; exit 1; }
node_bin="${LIQUIDSLIDE_NODE:-$(command -v node || true)}"
if [[ ! -x "$node_bin" ]]; then
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node /Applications/ChatGPT.app/Contents/Resources/node; do
    if [[ -x "$candidate" ]]; then node_bin="$candidate"; break; fi
  done
fi
[[ -x "$node_bin" ]] && "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || { echo '此版本需要 Node.js 20 或更新版本。'; exit 1; }
bash trust-localhost.sh
mkdir -p "$appdir" "$wef" "$(dirname "$plist")"
# Keep installation files independent of the source checkout.
revision=$(shasum -a 256 "$site/mac.html" "$site/mac-commands.html" "$site/mac-dialog.html" serve.mjs ribbon.mjs service-api.mjs native-service.mjs native-ribbon.mjs native/* manifest-template.xml | shasum -a 256 | cut -c1-16)
release="$appdir/releases/$revision"
mkdir -p "$release"
ditto "$site" "$release/site"
cp serve.mjs ribbon.mjs service-api.mjs native-service.mjs native-ribbon.mjs manifest-template.xml "$release/"
ditto native "$release/native"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
p="$stage/service.plist"
plutil -create xml1 "$p"
plutil -insert Label -string "$agent" "$p"
plutil -insert ProgramArguments -xml '<array/>' "$p"
plutil -insert ProgramArguments.0 -string "$node_bin" "$p"
plutil -insert ProgramArguments.1 -string "$release/serve.mjs" "$p"
plutil -insert ProgramArguments.2 -string "$release/site" "$p"
plutil -insert RunAtLoad -bool true "$p"
plutil -insert KeepAlive -bool true "$p"
plutil -insert StandardErrorPath -string "$appdir/server.log" "$p"
if ! cmp -s "$p" "$plist" || ! launchctl print "$domain/$agent" >/dev/null 2>&1; then
  if launchctl print "$domain/$agent" >/dev/null 2>&1; then launchctl bootout "$domain/$agent"; fi
  cp "$p" "$plist"
  # launchd may still be releasing the old job just after a successful bootout.
  for attempt in {1..20}; do
    if launchctl bootstrap "$domain" "$plist" 2>"$stage/bootstrap.log"; then break; fi
    if [[ "$attempt" -eq 20 ]]; then cat "$stage/bootstrap.log" >&2; exit 1; fi
    sleep .25
  done
fi
ready=false
for attempt in {1..40}; do
  if /usr/bin/curl --noproxy '*' --silent --fail --cacert "$appdir/tls/localhost.crt" https://localhost:39831/mac.html -o "$stage/served" && cmp -s "$stage/served" "$site/mac.html"; then ready=true; break; fi
  sleep .25
done
[[ "$ready" = true ]] || { echo "本地面板服务启动失败，请查看 $appdir/server.log"; exit 1; }
test -s "$wef/LiquidSlide.xml"
native_root="$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/LiquidSlideNative"
companion="$native_root/LiquidSlideNative.ppam"
mkdir -p "$native_root"
if ! cmp -s native/LiquidSlideNative.ppam "$companion"; then
  if [[ -f "$companion" ]]; then /usr/bin/osascript native/manage.applescript remove "$companion"; fi
  cp native/LiquidSlideNative.ppam "$companion"
  rm -f "$native_root/slots.txt"
fi
/usr/bin/osascript native/manage.applescript enable "$companion"
# Rebuild the native controls from the user's saved order after an upgrade.
"$node_bin" --input-type=module -e 'import {readFile} from "node:fs/promises"; import {refreshPins} from "./native-service.mjs"; let state; try { state=JSON.parse(await readFile(process.argv[1],"utf8")); } catch(e) { if(e.code!=="ENOENT") throw e; } await refreshPins(state?.pins ?? []);' "$appdir/preferences.json"
echo 'LiquidSlide 已安装。首次使用可打开随附的 LiquidSlide-Mac.pptx，再点击 LiquidSlide → 打开面板。'
