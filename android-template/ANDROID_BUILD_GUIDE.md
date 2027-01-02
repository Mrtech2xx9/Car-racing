# DRAVYRON RACING — Android APK Build Guide

This repository is configured to build a fullscreen landscape **Android APK** using **Capacitor 7**, **Java 21**, **Google Mobile Ads SDK**, and **UMP consent**:

- `capacitor.config.json` — App ID `com.dravyron.racing`, dark theme `#09090b` (JSON avoids TypeScript 7 loader issues in Capacitor CLI 7)
- `android-template/DravyronNativeBridge.java` — Persistent player storage, AdMob Banner/Interstitial/Rewarded/App Open, UMP consent, immersive fullscreen mode
- `android-template/setup-capacitor-ads.mjs` — Automatically wires `MainActivity.java`, `build.gradle`, `AndroidManifest.xml`, and `gradle.properties`
- `.github/workflows/build-android-apk.yml` — Automated GitHub Actions APK build

## Option A: Build APK Automatically on GitHub Actions
1. Push this repository to GitHub (`main` or `master`).
2. *(Optional)* In GitHub **Settings → Secrets and variables → Actions → Variables**, add:
   - `ADMOB_APP_ID` = `ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX` (defaults to Google test App ID if unset)
   - `CAPACITOR_SERVER_URL` = `https://your-live-server.example.com` (needed for online catalog, multiplayer, and server-verified rewarded ad claims)
3. Open the **Actions** tab → **Build Android APK** → download the **`dravyron-racing-debug-apk`** artifact and extract `app-debug.apk`.

## Option B: Build Locally with Android Studio
Requires **Node.js 22**, **Java 21**, and **Android Studio** (with Android SDK 35 & Build Tools 35.0.0):

```bash
npm install
npm run build
npm install --no-save @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
npx cap add android
node android-template/setup-capacitor-ads.mjs
npx cap sync android
cd android && ./gradlew assembleDebug --no-daemon
```

The built APK is written to:
`android/app/build/outputs/apk/debug/app-debug.apk`
