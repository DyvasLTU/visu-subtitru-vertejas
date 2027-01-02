#!/bin/bash
# Installs the app in a running emulator, opens a film with the system's file picker, saves its subtitles.
set -eux
out=/tmp/phone; mkdir -p $out; cd "$(dirname "$0")"
app=lt.dovilismalinauskas.srtvertejas
ui() { for _ in 1 2 3; do adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && break; sleep 2; done; adb exec-out cat /sdcard/ui.xml; }
shot() { adb exec-out screencap -p > "$out/$1.png"; }
# tap TEXT: waits for something with this text on the screen and taps it
tap() {
  for _ in $(seq 20); do
    ui > /tmp/ui.xml
    # A slow emulator asks about its own launcher: "isn't responding. Close app / Wait".
    if grep -q "t responding" /tmp/ui.xml; then
      adb shell input tap $(grep -oE 'text="Wait"[^>]*bounds="[^"]*"' /tmp/ui.xml | grep -oE 'bounds.*' | grep -oE '[0-9]+' | tr '\n' ' ' | awk '{print int(($1+$3)/2), int(($2+$4)/2)}'); sleep 3; continue
    fi
    xy=$(python3 -c '
import re, sys
s = sys.stdin.read()
for m in re.finditer(r"<node [^>]*>", s):
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", m[0]))
    if re.search(sys.argv[1], a.get("text", "") or a.get("content-desc", "")) and a.get("bounds") != "[0,0][0,0]":
        x, y, X, Y = map(int, re.findall(r"\d+", a["bounds"])); print((x + X) // 2, (y + Y) // 2); break
' "$1" < /tmp/ui.xml)
    if [ -n "$xy" ]; then adb shell input tap $xy; return; fi
    sleep 2
  done
  shot 99-missing; echo "not on the screen: $1"; ui | grep -oE '(text|content-desc)="[^"]+"' | tr '\n' ' '; adb logcat -d | grep -i "AndroidRuntime\|chromium\|GoLog" | tail -20; return 1
}
# The pictures of the screen, small, go to the log.
trap 'set +x; python3 pictures.py $out' EXIT
for _ in $(seq 20); do adb push test.mkv /sdcard/Download/test.mkv && break; sleep 3; done # the storage opens a little after the start
adb shell ls /sdcard/Download/test.mkv
adb shell content call --uri content://media --method scan_volume --arg external_primary
adb shell settings put global hide_error_dialogs 1 # a slow emulator complains about its own launcher
adb install "$1"
adb shell am start -W -n $app/.MainActivity; sleep 10; shot 1-start
tap '^Extract subtitles from a film'; sleep 4; shot 2-picker
tap '^Show roots'; sleep 2; tap '^Downloads$'; sleep 2
tap '^test.mkv$'; sleep 4; shot 3-film
tap '^Download \.srt'; sleep 3; shot 4-save
tap '^(SAVE|Save)$'; sleep 3; shot 5-saved
tap '^Translate$'; sleep 3; shot 6-opened
adb shell 'cat /sdcard/Download/*.srt' | tee $out/saved.srt; grep -q 'Good morning, <i>Anna</i>.' $out/saved.srt
# The internet: the answer about updates is in the next picture.
tap '^Help$'; tap '^Check for updates'; sleep 2; shot 7-updates
adb shell input keyevent BACK; sleep 1; adb shell am start -n $app/.MainActivity; sleep 2; shot 8-again
adb shell pidof $app
# The update: an app that asks this computer instead of GitHub finds 9.9 and installs it after two questions.
python3 update_server.py "$3" & sleep 2
adb install -r "$2"; adb shell appops set $app REQUEST_INSTALL_PACKAGES allow
adb shell am start -W -n $app/.MainActivity
tap '^New version 9.9'; shot 9a-new; tap '^Update$'; sleep 12; shot 9b-asks
tap '^(Update|UPDATE|Install|INSTALL)$'; sleep 15; shot 9c-after
adb shell dumpsys package $app | grep versionName | tee /tmp/v.txt; grep -q 'versionName=9.9' /tmp/v.txt
adb shell am start -W -n $app/.MainActivity; sleep 6; shot 9d-updated
adb logcat -d | grep -i "GoLog\|AndroidRuntime" | tail -20 || true
