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
# Whatever stops this script, the phone's log comes out with it, and what fell over stands in the run.
end() { R=$?; adb logcat -d > "$OUT/log.txt" || true; grep -E -A 30 "FATAL EXCEPTION|Fatal signal" "$OUT/log.txt" | cut -c1-260 | head -90 || true; exit $R; }
trap end EXIT
stands() { if adb logcat -d | grep -qE "FATAL EXCEPTION|Fatal signal"; then echo "it fell over: $1"; exit 1; fi; }
news() { adb shell cmd notification list | tr -d '\r' | grep -F "|$APP|" | cut -d'|' -f3 | sort | tr '\n' ' '; }
adb root || true; sleep 3; adb wait-for-device
# The made phone's Chrome shall not begin with its questions for a first time.
adb shell "echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line"
adb shell am set-debug-app --persistent com.android.chrome
adb shell pm grant com.android.chrome android.permission.POST_NOTIFICATIONS || true # else its own card lies over the page
# A slow made phone says "Pixel Launcher isn't responding" over our screen. What falls over in our app is read in the log (`stands`).
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null || true
adb shell am force-stop com.google.android.apps.nexuslauncher || true; sleep 15
adb install -r "$1"
adb logcat -c
adb shell am start -W -n $APP/.HeyActivity; sleep 3; shot 1-not-taught
adb shell "am start -W -n $APP/.HeyActivity --es name Nidhi --es numbers '$(cat test/taught.json)' --es word 0123456789abcdef0123456789abcdef"; sleep 2; shot 2-ready
adb shell pm grant $APP android.permission.RECORD_AUDIO
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS || true
adb shell appops set $APP SYSTEM_ALERT_WINDOW allow
adb shell dumpsys deviceidle whitelist +$APP >/dev/null
tap "Turn on"; sleep 6; shot 3-on
adb logcat -d -s DtsEar | tee "$OUT/ear.txt" | grep -q "listens"
adb shell dumpsys activity services $APP | grep -q "isForeground=true"
adb shell input keyevent HOME; sleep 4
adb shell dumpsys activity services $APP | grep -q "isForeground=true"
# The phone takes the memory back while the app is closed: she has to come back by herself, or nobody answers any more.
stands "she stays on"
adb shell appops set $APP SYSTEM_ALERT_WINDOW allow
adb logcat -c
WAS=$(adb shell pidof $APP | tr -d '\r'); echo "closed by the phone: $WAS"; [ -n "$WAS" ]; adb shell kill -9 $WAS
BACK=; for i in $(seq 1 24); do sleep 5; if adb logcat -d -s DtsEar | grep -q "listens"; then BACK=$((i * 5)); break; fi; done
adb logcat -d -s DtsEar ActivityTaskManager | tail -15; shot 3b-back
[ -n "$BACK" ] || { echo "she did not come back"; exit 1; }; echo "she listens again after $BACK s"
adb shell am start -W -n $APP/.HeyActivity; sleep 2; adb shell input swipe 500 1700 500 500 300; sleep 1; shot 4-on-below; 
# The phone's "I have started" may come late: she listens already, and nobody is told that she stopped.
adb shell am broadcast -a android.intent.action.BOOT_COMPLETED -p $APP >/dev/null; sleep 3
echo "news while she listens: $(news)"; [ "$(news)" = "1 " ]
# The app is swiped away: she stays, or is back within seconds.
adb shell am start -W -n $APP/com.google.androidbrowserhelper.trusted.LauncherActivity || true; sleep 12
adb shell input keyevent APP_SWITCH; sleep 3; shot 4b-recents; adb shell input swipe 540 1100 540 100 150; sleep 2; adb shell input keyevent HOME; sleep 12
adb shell dumpsys activity services $APP | grep -q "isForeground=true" || { echo "swiped away, and she is gone"; exit 1; }; echo "swiped away, and she listens"
# The way a person comes to that screen: a tap on the link in a page in Chrome (`device.heyScreen`), with a whole voice in it.
WEB=$(mktemp -d); python3 - "$WEB" <<'PY'
import sys, urllib.parse
n = urllib.parse.quote(open('test/taught.json').read(), safe='')
open(sys.argv[1] + '/h.html', 'w').write('<meta name=viewport content="width=device-width"><a style="display:block;height:95vh;background:#cde" href="intent://hey#Intent;scheme=dtsmoney;package=app.vercel.dtsmoney;S.name=Nidhi;S.numbers=' + n + ';S.word=0123456789abcdef0123456789abcdef;end">Turn on</a>')
PY
python3 -m http.server 8123 --directory "$WEB" >/dev/null 2>&1 & SRV=$!
adb shell am start -W -a android.intent.action.VIEW -d http://10.0.2.2:8123/h.html -p com.android.chrome; sleep 12; shot 4c-link
adb shell input tap 540 1200; sleep 5; shot 4d-from-the-page; kill $SRV || true
adb shell dumpsys activity activities | grep -E "ResumedActivity" | grep -q "HeyActivity" || { echo "the link of the page does not open her switch"; exit 1; }; echo "the link opens her switch"
adb shell input swipe 500 1700 500 500 300; sleep 1
tap "Turn off"; sleep 3; shot 5-off
echo "news when she is off: $(news)"; [ "$(news)" = "" ]
stands "Hey"
if adb shell dumpsys activity services $APP | grep -q "isForeground=true"; then echo "still on"; exit 1; fi
# "Tap to turn it on again": that one tap is enough. (Our own screen, closed to other apps: only root may open it from here.)
[ "$(adb shell id -u | tr -d '\r')" = 0 ]
adb shell am start -W -n $APP/.HeyAgain; sleep 6; shot 5b-again
adb shell dumpsys activity services $APP | grep -q "isForeground=true"
stands "again"
tap "Turn off"; sleep 3
if adb shell dumpsys activity services $APP | grep -q "isForeground=true"; then echo "still on"; exit 1; fi
# The app itself, then what happens when her name is called. (Signed with a key of the moment, so Chrome shows its address bar here.)
adb shell am start -W -n $APP/com.google.androidbrowserhelper.trusted.LauncherActivity || true; sleep 25; shot 6-app
stands "the app"
adb shell am start -W -n $APP/.CalledActivity; sleep 12; shot 7-called
stands "called"
# The library writes down which address it opens.
adb logcat -d -s TWALauncherActivity | grep -o "ask=call[^ ]*" | sed -E 's/word=[0-9a-f]+/word=…/' | head -1 | grep "ask=call"
# One tap: the screen that puts the widget there, the tile, and the ways of the widget itself.
adb logcat -c
adb shell am start -W -n $APP/.HomeActivity --es word 0123456789abcdef0123456789abcdef; sleep 3; shot 8-home
tap "Add to the home screen"; sleep 6; shot 9-pin
(tap "Add to home screen") || true; sleep 4; adb shell input keyevent HOME; sleep 4; shot 10-widget
stands "the widget"
adb shell cmd statusbar add-tile $APP/.TalkTile; sleep 3
adb shell cmd statusbar click-tile $APP/.TalkTile; sleep 12; shot 11-tile
adb logcat -d -s TWALauncherActivity | grep -o "ask=call" | head -1 | grep "ask=call"
stands "the tile"
# A bank's message marked in another app.
adb logcat -c
adb shell "am start -W -a android.intent.action.PROCESS_TEXT -t text/plain -n $APP/.TextActivity --es android.intent.extra.PROCESS_TEXT 'Rs.500 debited from A/c XX1234 to RAJU STORES'"; sleep 12; shot 12-text
stands "the marked words"
echo "the app stands"
