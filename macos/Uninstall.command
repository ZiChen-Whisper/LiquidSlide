#!/bin/bash
set -euo pipefail
appdir="$HOME/Library/Application Support/LiquidSlide"
/usr/bin/osascript -l JavaScript "$(dirname "$0")/companion/stop-old.js" "$appdir/releases"
native_root="$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/LiquidSlideNative"
if [[ -f "$native_root/LiquidSlideNative.ppam" ]]; then
  /usr/bin/osascript "$(dirname "$0")/native/manage.applescript" remove "$native_root/LiquidSlideNative.ppam"
  rm -f "$native_root/LiquidSlideNative.ppam" "$native_root/pins.txt" "$native_root/click-ready" "$native_root/click-pending" "$native_root/slots.txt"
  rmdir "$native_root" 2>/dev/null || true
fi
agent=org.liquidslide.powerpoint
domain="gui/$(id -u)"
if launchctl print "$domain/$agent" >/dev/null 2>&1; then launchctl bootout "$domain/$agent"; fi
rm -f "$HOME/Library/LaunchAgents/$agent.plist" "$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/LiquidSlide.xml"
bash "$(dirname "$0")/remove-certificate.sh" "$appdir/tls/localhost.crt"
rm -rf "$appdir/releases" "$appdir/tls"
rm -f "$appdir/server.log"
echo 'LiquidSlide 本地服务和加载项已移除。请在方便时重启 PowerPoint。'
