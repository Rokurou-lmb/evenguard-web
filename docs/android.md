# Try Evenguard on an Android phone

The test app is an APK that runs all of Evenguard on the phone: the page, the server and the Markdown files. It needs no computer and no internet connection. It is only for testing. It does not connect to the Evenguard on your computer, and nobody else can join a campaign in it.

It needs Android 11 or later on a 64-bit phone.

## Install it

1. On the phone, open the [latest release](https://github.com/Rokurou-lmb/evenguard-web/releases/latest) and download `evenguard-test-….apk`.
2. Open the file. Android asks you to allow installs from your browser, and may warn that it does not know the developer.
3. Open *Evenguard Test* and choose a username and password. This account exists only on the phone.

Install a newer version over the old one to keep what you saved. Uninstalling the app, or clearing its storage, deletes everything in it. That is also the way out of a forgotten password.

To test as a player, copy an invite link from the campaign and open it in the phone's browser while the app is running. The browser then has its own login.

## How it works

- `src/server/phone.ts` starts the same server as on a computer. `npm run build:phone` puts it and its packages into one file, next to the built page.
- `android` is the app. It runs that file with [Node.js for Mobile Apps](https://github.com/nodejs-mobile/nodejs-mobile) and shows the page in a web view.
- That Node.js is version 18, the newest one there is for phones, and gets no more security fixes. The server accepts connections only from the phone itself.
- `android/app/test.keystore` signs the APK. The key is public on purpose, so that every test version can replace the one before. It does not prove who built an APK, so install only the ones from this repository's releases. An app for the Play Store would need a private key.

## Build it

You need the Android SDK with NDK 27.3.13750724 and CMake, and a JDK, version 17 or later.

```sh
npm ci
npm run build:phone
cd android
./gradlew :app:assembleRelease
```

The APK is in `android/app/build/outputs/apk/release`. `node android/check.mjs <apk>` installs it on a connected phone or emulator, creates a character and checks that it is still there after a restart. It deletes the test app's data first.
