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
[[ -f "$site/mac.html" && -f "$site/companion.html" ]] || { echo '请先在项目目录运行 npm ci 和 npm run build:mac。'; exit 1; }
valid_node() {
  [[ "$1" = /* && -f "$1" && -x "$1" ]] &&
    "$1" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' >/dev/null 2>&1
}
node_bin="${LIQUIDSLIDE_NODE:-}"
if [[ -n "$node_bin" ]]; then
  valid_node "$node_bin" || { echo "LIQUIDSLIDE_NODE 需要指向 Node.js 20 或更新版本的可执行文件（绝对路径）：$node_bin" >&2; exit 1; }
else
  # macOS associates access to the PowerPoint container with the executable that requested it.
  previous_node=''
  if [[ -f "$plist" ]]; then previous_node=$(plutil -extract ProgramArguments.0 raw -o - "$plist" 2>/dev/null || true); fi
  for candidate in "$previous_node" "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node /Applications/ChatGPT.app/Contents/Resources/node; do
    if valid_node "$candidate"; then node_bin="$candidate"; break; fi
  done
  [[ -n "$node_bin" ]] || { echo '此版本需要 Node.js 20 或更新版本。' >&2; exit 1; }
fi
bash trust-localhost.sh
mkdir -p "$appdir/releases" "$wef" "$(dirname "$plist")"
stage=$(mktemp -d "$appdir/releases/.install.XXXXXX")
trap 'rm -rf "$stage"' EXIT
candidate="$stage/release"
mkdir "$candidate"
ditto "$site" "$candidate/site"
cp serve.mjs runtime-update.mjs ribbon.mjs service-api.mjs panel-broker.mjs wakeup.mjs panel-window.mjs native-service.mjs native-ribbon.mjs manifest-template.xml "$candidate/"
ditto native "$candidate/native"
if [[ -d LiquidSlide.app ]]; then
  ditto LiquidSlide.app "$candidate/LiquidSlide.app"
elif [[ -f companion/build.sh ]] && [[ "$(/usr/bin/sw_vers -productVersion | cut -d. -f1)" -ge 26 ]]; then
  bash companion/build.sh "$candidate/LiquidSlide.app"
elif [[ -f thumbnail/build.sh ]]; then
  bash thumbnail/build.sh "$(uname -m)" "$candidate/native/LiquidSlideThumbnail"
elif [[ ! -f companion/build.sh ]]; then
  echo '安装包缺少 LiquidSlide.app，请重新解压。' >&2; exit 1
fi
if [[ -d "$candidate/LiquidSlide.app" ]]; then codesign --verify --strict --all-architectures "$candidate/LiquidSlide.app"; fi
revision=$(cd "$candidate" && find . -type f -exec shasum -a 256 {} + | LC_ALL=C sort | shasum -a 256 | cut -c1-16)
release="$appdir/releases/$revision"
"$node_bin" -e 'try {require("node:fs").renameSync(process.argv[1],process.argv[2])} catch(e) {if(e.code!=="ENOTEMPTY" && e.code!=="EEXIST")throw e}' "$candidate" "$release"
# Keep the previous service and Office manifest usable if the upgrade cannot start.
service_changed=false
was_running=false
native_changed=false
native_root="$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/LiquidSlideNative"
companion="$native_root/LiquidSlideNative.ppam"
[[ ! -f "$plist" ]] || cp "$plist" "$stage/previous.plist"
[[ ! -f "$wef/LiquidSlide.xml" ]] || cp "$wef/LiquidSlide.xml" "$stage/previous.xml"
if launchctl print "$domain/$agent" >/dev/null 2>&1; then was_running=true; fi
restore_file() {
  if [[ -f "$1" ]]; then cp "$1" "$2"; else rm -f "$2"; fi
}
finish() {
  local status=$?
  trap - EXIT
  if [[ "$status" != 0 ]]; then
    set +e
    if [[ "$service_changed" = true ]]; then
      if launchctl print "$domain/$agent" >/dev/null 2>&1; then launchctl bootout "$domain/$agent"; fi
      restore_file "$stage/previous.plist" "$plist"
      restore_file "$stage/previous.xml" "$wef/LiquidSlide.xml"
      if [[ "$was_running" = true && -s "$plist" ]]; then
        for attempt in {1..20}; do launchctl bootstrap "$domain" "$plist" && break; sleep .25; done
      fi
    fi
    if [[ "$native_changed" = true ]]; then
      /usr/bin/osascript "$release/native/manage.applescript" remove "$companion"
      restore_file "$stage/previous.ppam" "$companion"
      restore_file "$stage/previous-images" "$native_root/ribbon-images.json"
      restore_file "$stage/previous-appearance" "$native_root/ribbon-appearance.txt"
      restore_file "$stage/previous-language" "$native_root/ribbon-language.txt"
      restore_file "$stage/previous-slots" "$native_root/slots.txt"
      restore_file "$stage/previous-pins" "$native_root/pins.txt"
      if [[ -f "$companion" ]]; then /usr/bin/osascript "$release/native/manage.applescript" enable "$companion"; fi
    fi
  fi
  rm -rf "$stage"
  exit "$status"
}
trap finish EXIT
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
log="$appdir/server.log"
log_inode=$(stat -f %i "$log" 2>/dev/null || true)
log_offset=$(stat -f %z "$log" 2>/dev/null || echo 0)
report_startup_failure() {
  if [[ -f "$log" ]]; then
    local offset=$log_offset
    if [[ "$(stat -f %i "$log")" != "$log_inode" || "$(stat -f %z "$log")" -lt "$offset" ]]; then offset=0; fi
    tail -c "+$((offset + 1))" "$log" > "$stage/startup-errors"
    if grep -Eq 'EPERM|[Oo]peration not permitted' "$stage/startup-errors"; then
      echo "macOS 拒绝了本地服务的文件访问权限。使用的 Node：$node_bin" >&2
      if grep -Fq 'Documents/wef' "$stage/startup-errors"; then
        echo "服务需要在 PowerPoint 的 wef 目录注册加载项。请在 macOS 的访问提示中允许该 Node 访问 PowerPoint 的数据，再重新运行安装。" >&2
      fi
      echo '如果其他 Node 已获授权，可将 LIQUIDSLIDE_NODE 设为该可执行文件的绝对路径再安装。' >&2
    fi
  fi
  echo "本地面板服务启动失败，请查看 $log" >&2
}
# A running inspector restores its document through the service revision that docked it.
if ! /usr/bin/osascript -l JavaScript companion/stop-old.js "$appdir/releases" "$release"; then
  echo '安装尚未切换本地服务。请关闭旧工作台，再重新运行安装。' >&2
  exit 1
fi
if ! cmp -s "$p" "$plist" || ! launchctl print "$domain/$agent" >/dev/null 2>&1; then
  if launchctl print "$domain/$agent" >/dev/null 2>&1; then launchctl bootout "$domain/$agent"; fi
  service_changed=true
  cp "$p" "$plist"
  # launchd may still be releasing the old job just after a successful bootout.
  for attempt in {1..20}; do
    if launchctl bootstrap "$domain" "$plist" 2>"$stage/bootstrap.log"; then break; fi
    if [[ "$attempt" -eq 20 ]]; then cat "$stage/bootstrap.log" >&2; report_startup_failure; exit 1; fi
    sleep .25
  done
fi
ready=false
for attempt in {1..40}; do
  if /usr/bin/curl --noproxy '*' --silent --fail --cacert "$appdir/tls/localhost.crt" https://localhost:39831/mac.html -o "$stage/served" && cmp -s "$stage/served" "$site/mac.html" && \
     /usr/bin/curl --noproxy '*' --silent --fail --cacert "$appdir/tls/localhost.crt" https://localhost:39831/companion.html -o "$stage/workbench" && cmp -s "$stage/workbench" "$site/companion.html"; then ready=true; break; fi
  sleep .25
done
[[ "$ready" = true ]] || { report_startup_failure; exit 1; }
test -s "$wef/LiquidSlide.xml"
mkdir -p "$native_root"
if ! cmp -s "$release/native/LiquidSlideNative.ppam" "$companion"; then
  [[ ! -f "$companion" ]] || cp "$companion" "$stage/previous.ppam"
  [[ ! -f "$native_root/ribbon-language.txt" ]] || cp "$native_root/ribbon-language.txt" "$stage/previous-language"
  [[ ! -f "$native_root/ribbon-images.json" ]] || cp "$native_root/ribbon-images.json" "$stage/previous-images"
  [[ ! -f "$native_root/ribbon-appearance.txt" ]] || cp "$native_root/ribbon-appearance.txt" "$stage/previous-appearance"
  [[ ! -f "$native_root/slots.txt" ]] || cp "$native_root/slots.txt" "$stage/previous-slots"
  [[ ! -f "$native_root/pins.txt" ]] || cp "$native_root/pins.txt" "$stage/previous-pins"
  native_changed=true
  if [[ -f "$companion" ]]; then /usr/bin/osascript "$release/native/manage.applescript" remove "$companion"; fi
  cp "$release/native/LiquidSlideNative.ppam" "$companion"
  rm -f "$native_root/ribbon-images.json" "$native_root/ribbon-appearance.txt" "$native_root/slots.txt" "$native_root/ribbon-language.txt"
fi
/usr/bin/osascript "$release/native/manage.applescript" enable "$companion"
# Rebuild the native controls from the user's saved order after an upgrade.
(cd "$release" && "$node_bin" --input-type=module -e 'import {readFile} from "node:fs/promises"; import {refreshPins} from "./native-service.mjs"; let state; try { state=JSON.parse(await readFile(process.argv[1],"utf8")); } catch(e) { if(e.code!=="ENOENT") throw e; } await refreshPins(state?.pins ?? [],state?.language ?? "zh");' "$appdir/preferences.json")
echo 'LiquidSlide 已安装。首次使用可打开随附的 LiquidSlide-Mac.pptx，再点击 LiquidSlide → 打开工作台。'
