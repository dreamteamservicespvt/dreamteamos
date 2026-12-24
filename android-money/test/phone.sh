#!/bin/sh
# On a made phone (the workflow): the app is installed, "Hey" is switched on, the microphone opens, and nothing falls over.
set -e
APP=app.vercel.dtsmoney; OUT=${OUT:-out}; mkdir -p "$OUT"
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
tap() { # the middle of the first thing on the screen with these words
  adb shell uiautomator dump /sdcard/w.xml >/dev/null
  P=$(adb exec-out cat /sdcard/w.xml | tr '>' '\n' | grep -F "text=\"$1\"" | head -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  [ -n "$P" ] || { echo "not on the screen: $1"; shot missing; exit 1; }
  set -- $P; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
}
adb install -r "$1"
adb logcat -c
adb shell am start -W -n $APP/.HeyActivity; sleep 3; shot 1-not-taught
adb shell "am start -W -n $APP/.HeyActivity --es name Nidhi --es numbers '$(cat test/taught.json)' --es word 0123456789abcdef0123456789abcdef"; sleep 2; shot 2-ready
adb shell pm grant $APP android.permission.RECORD_AUDIO
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS || true
tap "On cheyyi"; sleep 6; shot 3-on
adb logcat -d -s DtsEar | tee "$OUT/ear.txt" | grep -q "listens"
adb shell dumpsys activity services $APP | grep -q "isForeground=true"
adb shell input keyevent HOME; sleep 4
adb shell dumpsys activity services $APP | grep -q "isForeground=true"
adb shell am start -W -n $APP/.HeyActivity; sleep 2; adb shell input swipe 500 1700 500 500 300; sleep 1; shot 4-on-below; tap "Off cheyyi"; sleep 2; shot 5-off
if adb shell dumpsys activity services $APP | grep -q "isForeground=true"; then echo "still on"; exit 1; fi
# The app itself, then what happens when her name is called. (Signed with a key of the moment, so Chrome shows its address bar here.)
adb shell am start -W -n $APP/com.google.androidbrowserhelper.trusted.LauncherActivity || true; sleep 25; shot 6-app
adb root || true; sleep 3; adb wait-for-device
adb shell am start -W -n $APP/.CalledActivity; sleep 12; shot 7-called
adb shell dumpsys activity activities | grep -o "ask=call[^ ]*" | sed -E 's/word=[0-9a-f]+/word=…/' | head -1 | grep "ask=call"
adb logcat -d > "$OUT/log.txt"
if grep -E "FATAL EXCEPTION|Fatal signal" "$OUT/log.txt"; then echo "it fell over"; exit 1; fi
echo "the app stands"
