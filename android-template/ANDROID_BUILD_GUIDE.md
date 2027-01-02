# DRAVYRON RACING — Android APK Build & AdMob Integration Guide

This repository already contains:
- `capacitor.config.ts` (Capacitor build configuration with `webDir: "dist"`)
- `android-template/DravyronNativeBridge.kt` (official Google Mobile Ads SDK + UMP consent + persistent Android per-player storage)

Because this workspace runs in Linux/Web without an Android SDK toolchain, run the steps below on your local machine with **Node.js 20+** and **Android Studio**:

## 1. Install Capacitor Android Packages & Build Web Assets
```bash
npm install
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
```

## 2. Add Official Google Mobile Ads SDK & UMP to Android
In `android/app/build.gradle`:
```gradle
dependencies {
    implementation 'com.google.android.gms:play-services-ads:23.6.0'
    implementation 'com.google.android.ump:user-messaging-platform:3.1.0'
}
```

In `android/app/src/main/AndroidManifest.xml` (inside `<application>`):
```xml
<meta-data
    android:name="com.google.android.gms.ads.APPLICATION_ID"
    android:value="YOUR_ADMOB_APP_ID" />
```
*(Use official Google test App ID `ca-app-pub-3940256099942547~3347511713` during testing; switch to your approved production App ID only before Play Store release.)*

## 3. Attach the Kotlin Native Bridge
Copy `android-template/DravyronNativeBridge.kt` to `android/app/src/main/java/com/dravyron/racing/DravyronNativeBridge.kt` and call it from `MainActivity.kt` after `super.onCreate(savedInstanceState)`:
```kotlin
val nativeBridge = DravyronNativeBridge(this, bridge.webView)
nativeBridge.injectIntoWebView()
```

## 4. Point Android Web App to Your Live Central Backend
If players install the APK on mobile devices and connect to your hosted central catalog server (`https://your-domain.com`), configure `server.url` (or build with relative API routing) and ensure your backend server mounts persistent disk storage on `/app/data` (or `data/`) so Admin Published versions, cars, tracks, and GLB assets survive restarts.

## 5. Build & Test APK
1. Keep `ADMOB_TEST_MODE=true` while testing on your Android device — confirm **Test Ad** badges appear.
2. Verify that Player saves persist across app force-close/relaunch via `DravyronNativeStorage` + `IndexedDB`, and that publishing from Admin updates the catalog without resetting player coins, cars, or Career progress.
3. Once Google AdMob approves your app, switch `ADMOB_ENABLED=true` and `ADMOB_TEST_MODE=false` (or publish in **Admin → Ad Management → Global Publish**).
