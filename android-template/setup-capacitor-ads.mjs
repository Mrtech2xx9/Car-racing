import fs from 'node:fs';
import path from 'node:path';

const TEST_ADMOB_APP_ID = 'ca-app-pub-3940256099942547~3347511713';
const ADMOB_APP_ID_RE = /^ca-app-pub-\d{16}~\d{10}$/;

const root = process.cwd();
const androidDir = path.join(root, 'android');
const javaPkgDir = path.join(androidDir, 'app/src/main/java/com/dravyron/racing');
const bridgeSrc = path.join(root, 'android-template/DravyronNativeBridge.java');
const bridgeDst = path.join(javaPkgDir, 'DravyronNativeBridge.java');
const mainActivityPath = path.join(javaPkgDir, 'MainActivity.java');
const appBuildGradlePath = path.join(androidDir, 'app/build.gradle');
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
const gradlePropsPath = path.join(androidDir, 'gradle.properties');

if (!fs.existsSync(androidDir)) {
  console.error('android/ directory not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Copy hardened Java native bridge
fs.mkdirSync(javaPkgDir, { recursive: true });
fs.copyFileSync(bridgeSrc, bridgeDst);
console.log('[setup] Copied DravyronNativeBridge.java');

// 2. Patch MainActivity.java for bridge, immersive fullscreen game mode, and cleanup
const mainActivityJava = `package com.dravyron.racing;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private DravyronNativeBridge dravyronBridge;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            dravyronBridge = new DravyronNativeBridge(this, this.bridge.getWebView());
            dravyronBridge.injectIntoWebView();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && dravyronBridge != null) {
            dravyronBridge.enableImmersiveFullscreen();
        }
    }

    @Override
    public void onDestroy() {
        if (dravyronBridge != null) {
            dravyronBridge.destroy();
            dravyronBridge = null;
        }
        super.onDestroy();
    }
}
`;
fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
console.log('[setup] Wrote MainActivity.java with native bridge & immersive fullscreen');

// 3. Patch top-level dependencies block in android/app/build.gradle with Google Mobile Ads SDK + UMP
if (!fs.existsSync(appBuildGradlePath)) {
  console.error(`Missing ${appBuildGradlePath}`);
  process.exit(1);
}
let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
const depsToAdd = [
  "implementation 'com.google.android.gms:play-services-ads:23.6.0'",
  "implementation 'com.google.android.ump:user-messaging-platform:3.1.0'",
].filter((line) => !gradle.includes(line.split(':')[1]));

if (depsToAdd.length > 0) {
  const block = depsToAdd.map((l) => `    ${l}`).join('\n');
  if (/^dependencies\s*\{/m.test(gradle)) {
    gradle = gradle.replace(/^dependencies\s*\{/m, `dependencies {\n${block}`);
  } else {
    gradle += `\n\ndependencies {\n${block}\n}\n`;
  }
  console.log('[setup] Patched android/app/build.gradle with AdMob SDK + UMP');
} else {
  console.log('[setup] AdMob SDK + UMP already present in android/app/build.gradle');
}

const rawVersionCode = Number.parseInt(process.env.APP_VERSION_CODE || '', 10);
if (Number.isFinite(rawVersionCode) && rawVersionCode > 0) {
  gradle = gradle.replace(/\bversionCode\s+\d+/, `versionCode ${rawVersionCode}`);
  console.log(`[setup] Set versionCode=${rawVersionCode}`);
}
const rawVersionName = (process.env.APP_VERSION_NAME || '').trim();
if (rawVersionName && /^[0-9A-Za-z._-]+$/.test(rawVersionName)) {
  gradle = gradle.replace(/\bversionName\s+"[^"]*"/, `versionName "${rawVersionName}"`);
  console.log(`[setup] Set versionName=${rawVersionName}`);
}

fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');

// 4. Patch AndroidManifest.xml (permissions, landscape game orientation, hardware acceleration, AdMob App ID)
const rawAppId = (process.env.ADMOB_APP_ID || '').trim();
const appId = ADMOB_APP_ID_RE.test(rawAppId) ? rawAppId : TEST_ADMOB_APP_ID;
if (rawAppId && appId === TEST_ADMOB_APP_ID) {
  console.warn(`[setup] ADMOB_APP_ID "${rawAppId}" is invalid; falling back to Google test App ID.`);
}

if (!fs.existsSync(manifestPath)) {
  console.error(`Missing ${manifestPath}`);
  process.exit(1);
}
let manifest = fs.readFileSync(manifestPath, 'utf8');

for (const perm of ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE']) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '</manifest>',
      `    <uses-permission android:name="${perm}" />\n</manifest>`
    );
  }
}

// Enable hardware acceleration for smooth 3D WebGL racing
if (!manifest.includes('android:hardwareAccelerated=')) {
  manifest = manifest.replace(/<application(\s)/, '<application\n        android:hardwareAccelerated="true"$1');
}

// Lock to landscape for racing gameplay
if (manifest.includes('android:name=".MainActivity"') && !manifest.includes('android:screenOrientation=')) {
  manifest = manifest.replace(
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"'
  );
}

// Set or replace AdMob APPLICATION_ID meta-data
if (manifest.includes('com.google.android.gms.ads.APPLICATION_ID')) {
  manifest = manifest.replace(
    /<meta-data[\s\S]*?android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"[\s\S]*?\/>/,
    `<meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="${appId}" />`
  );
} else {
  manifest = manifest.replace(
    '</application>',
    `    <meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="${appId}" />\n    </application>`
  );
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log(`[setup] Patched AndroidManifest.xml (landscape + HW accel + APPLICATION_ID=${appId})`);

// 5. Ensure adequate Gradle memory on CI runners
if (fs.existsSync(gradlePropsPath)) {
  let props = fs.readFileSync(gradlePropsPath, 'utf8');
  if (!props.includes('org.gradle.jvmargs=')) {
    props += '\norg.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\n';
    fs.writeFileSync(gradlePropsPath, props, 'utf8');
  }
}

// 6. Safeguard native bridge & AdMob classes against R8/ProGuard stripping in release builds
const proguardPath = path.join(androidDir, 'app/proguard-rules.pro');
const keepMarker = '# DRAVYRON_NATIVE_BRIDGE_KEEP';
const keepRules = `
${keepMarker}
-keepattributes JavascriptInterface
-keepclassmembers class com.dravyron.racing.DravyronNativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.dravyron.racing.DravyronNativeBridge { *; }
-keep class com.dravyron.racing.MainActivity { *; }
-keep class com.google.android.gms.ads.** { *; }
-keep class com.google.android.ump.** { *; }
`;
const existingProguard = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : '';
if (!existingProguard.includes(keepMarker)) {
  fs.writeFileSync(proguardPath, existingProguard + keepRules, 'utf8');
  console.log('[setup] Added native bridge & AdMob keep rules to proguard-rules.pro');
}

// 7. Install DRAVYRON RACING launcher icons, adaptive icons, and splash screens into Android res/
const resDir = path.join(androidDir, 'app/src/main/res');
const iconsSrcDir = path.join(root, 'android-template/icons');
if (fs.existsSync(iconsSrcDir) && fs.existsSync(resDir)) {
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const srcDensityDir = path.join(iconsSrcDir, density);
    const dstDensityDir = path.join(resDir, `mipmap-${density}`);
    if (!fs.existsSync(srcDensityDir)) continue;
    fs.mkdirSync(dstDensityDir, { recursive: true });
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const srcFile = path.join(srcDensityDir, file);
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, path.join(dstDensityDir, file));
      }
    }
  }

  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#09090B</color>\n</resources>\n`,
    'utf8'
  );

  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  const adaptiveXml = (fgName) =>
    `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/${fgName}"/>\n</adaptive-icon>\n`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml('ic_launcher_foreground'), 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml('ic_launcher_foreground'), 'utf8');

  // Replace default Capacitor splash screens across all drawable* folders
  const landSplash = path.join(iconsSrcDir, 'splash-land.png');
  const portSplash = path.join(iconsSrcDir, 'splash-port.png');
  if (fs.existsSync(landSplash) && fs.existsSync(portSplash)) {
    for (const entry of fs.readdirSync(resDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('drawable')) continue;
      const targetSplash = path.join(resDir, entry.name, 'splash.png');
      if (fs.existsSync(targetSplash) || entry.name === 'drawable') {
        const srcSplash = entry.name.includes('port') ? portSplash : landSplash;
        fs.copyFileSync(srcSplash, targetSplash);
      }
    }
  }
  console.log('[setup] Installed DRAVYRON RACING Android launcher icons & splash screens');
}

