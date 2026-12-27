#!/bin/zsh
# Run on a Mac with the packaged add-in installed and the Chinese UI active.
# Uses two uniquely named, disposable copies. Never addresses a user's file by title alone.
set -eu
cd "${0:A:h:h:h}"
mkdir -p .codex-build
work=$(mktemp -d "$PWD/.codex-build/LSQA.XXXXXXXX")
print "测试记录保存在 $work"
swiftc macos/tests/workbench-access.swift -o "$work/ax"
unzip -p release-output/LiquidSlide-Mac-1.1.0.zip LiquidSlide-Mac/LiquidSlide-Mac.pptx > "$work/base.pptx"
a="${work:t}-A.pptx"
b="${work:t}-B.pptx"
function activeCopy() {
  [[ "$(osascript -e 'tell application id "com.microsoft.Powerpoint" to get full name of active presentation')" == "$work/$1" ]]
}
function inspector() {
  osascript -e 'tell application id "org.liquidslide.inspector" to activate'
  sleep 0.5
}
function awaitRow() {
  for attempt in {1..50}; do
    if "$work/ax" > "$work/ui.txt" && grep -Fq "$1" "$work/ui.txt"; then return 0; fi
    sleep 0.3
  done
  grep -E '连接文稿|应用效果|玻璃厚度数值|关闭|连接失败' "$work/ui.txt" | head -8
  print -u2 "未出现 $1"
  return 1
}
function checkTarget() {
  awaitRow "连接文稿 $1|"
  awaitRow 'AXStaticText||Star|'
  awaitRow 'AXButton|应用效果||enabled'
  activeCopy "$1"
  print "PowerPoint 和工作台均定位到 $1"
}
function switchTo() {
  inspector
  checkTarget "$1"
  "$work/ax" "连接文稿 $1"
  sleep 0.7
  awaitRow "连接 $2||enabled"
  "$work/ax" "连接 $2"
  for attempt in {1..32}; do
    if activeCopy "$2"; then break; fi
    sleep 0.25
  done
  sleep 2
  inspector
  checkTarget "$2"
}
function closeCopy() {
  [[ "$(osascript -e "tell application id \"com.microsoft.Powerpoint\" to get full name of presentation \"$1\"")" == "$work/$1" ]]
  osascript -e "tell application id \"com.microsoft.Powerpoint\" to close presentation \"$1\" saving no"
}
for file in "$b" "$a"; do
  cp "$work/base.pptx" "$work/$file"
  open -a 'Microsoft PowerPoint' "$work/$file"
  for attempt in {1..24}; do
    if activeCopy "$file"; then break; fi
    sleep 0.4
  done
  sleep 2
  activeCopy "$file"
  osascript -e "tell application id \"com.microsoft.Powerpoint\" to select shape \"Star\" of slide 1 of presentation \"$file\""
done
key=$(osascript macos/companion/window.applescript list | python3 -c 'import sys
rows=[x for x in sys.stdin.read().rstrip("\n").split(chr(29)) if x.split(chr(30))[0]==sys.argv[1]]
assert len(rows)==1
print(rows[0].encode("utf-16-be").hex())' "$work/$a")
osascript macos/companion/window.applescript switch "$key" >/dev/null
sleep 3
inspector
checkTarget "$a"
"$work/ax" 玻璃厚度
awaitRow '玻璃厚度数值|91|'
switchTo "$a" "$b"
awaitRow '玻璃厚度数值|90|'
switchTo "$b" "$a"
awaitRow '玻璃厚度数值|91|'
activeCopy "$a"
"$work/ax" 应用效果
awaitRow 'AXStaticText||已更新'
for file in "$a" "$b"; do
  [[ "$(osascript -e "tell application id \"com.microsoft.Powerpoint\" to get full name of presentation \"$file\"")" == "$work/$file" ]]
  osascript -e "tell application id \"com.microsoft.Powerpoint\" to save presentation \"$file\""
done
python3 - "$work/base.pptx" "$work/$a" "$work/$b" <<'PY'
from zipfile import ZipFile
from xml.etree.ElementTree import fromstring
import sys,json
def materials(file):
    with ZipFile(file) as archive:
        rows={}
        for name in archive.namelist():
            if not name.startswith("ppt/tags/") or not name.endswith(".xml"): continue
            table={el.get("name"):el.get("val") for el in fromstring(archive.read(name))}
            tags="".join(table[k] for k in sorted(table) if k.startswith("LIQUIDSLIDE_SETTINGS_V1_"))
            if tags: rows[name]=json.loads(tags)
        return rows
base,a,b=map(materials,sys.argv[1:])
assert base and sorted(x["thickness"] for x in base.values())==[90]*4
assert sorted(x["thickness"] for x in a.values())==[90,90,90,91]
assert sorted(json.dumps(x,sort_keys=True) for x in base.values())==sorted(json.dumps(x,sort_keys=True) for x in b.values())
PY
print '文件回读成功。A 只有一个厚度变成 91，B 的四组标签未变化。'
if [[ "${1:-}" == --restart ]]; then
  activeCopy "$a"
  launchctl kickstart -k "gui/$(id -u)/org.liquidslide.powerpoint"
  sleep 7
  inspector
  checkTarget "$a"
  awaitRow '玻璃厚度数值|91|'
fi
closeCopy "$a"
sleep 3
inspector
awaitRow 'AXButton|应用效果||disabled'
closeCopy "$b"
print '多窗口工作台回归通过'
