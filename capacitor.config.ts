/**
 * Capacitor configuration for packaging DRAVYRON RACING into an Android APK / AAB
 * with persistent native storage and the official Google Mobile Ads SDK bridge.
 *
 * Automated APK builds run via .github/workflows/build-android-apk.yml
 * or locally using android-template/ANDROID_BUILD_GUIDE.md.
 */
const serverUrl = (process.env.CAPACITOR_SERVER_URL || '').trim();

const config = {
  appId: 'com.dravyron.racing',
  appName: 'DRAVYRON RACING',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#09090b',
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
    ...(serverUrl ? { url: serverUrl, cleartext: false } : {}),
  },
};

export default config;
