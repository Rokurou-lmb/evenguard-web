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
  for _ in $(seq 60); do
    # Does nothing while the app runs. Right after the install, the first start can fail.
    adb shell am start -n "$id/io.github.rokurou_lmb.evenguard.MainActivity" >/dev/null
    if curl -sf http://127.0.0.1:38217/api/me && curl -sf http://127.0.0.1:38217/ | grep -q '<div id="root">'; then return; fi
    sleep 2
  done
  adb logcat -d -s nodejs libc AndroidRuntime
  echo "The server in the app does not answer." >&2
  exit 1
}

answers
# Android ends apps in the background, so starting again has to work too.
adb shell am force-stop "$id"
answers
sleep 5
adb exec-out screencap -p > screenshot.png
