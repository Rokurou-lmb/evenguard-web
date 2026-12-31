#!/bin/sh
# Installs the APK on the connected phone or emulator, and checks that the server inside it answers.
# Removes the installed test version and its data first.
set -eu
apk=$1
id=io.github.rokurou_lmb.evenguard.test
adb uninstall "$id" >/dev/null 2>&1 || true
adb install "$apk"
adb forward tcp:38217 tcp:38217

answers() {
  adb shell am start -W -n "$id/io.github.rokurou_lmb.evenguard.MainActivity"
  for _ in $(seq 60); do
    if curl -sf http://127.0.0.1:38217/api/me && curl -sf http://127.0.0.1:38217/ | grep -q '<div id="root">'; then return; fi
    sleep 1
  done
  adb logcat -d | tail -n 200
  echo "The server in the app does not answer." >&2
  exit 1
}

answers
# Android ends apps in the background, so starting again has to work too.
adb shell am force-stop "$id"
answers
sleep 5
adb exec-out screencap -p > screenshot.png
