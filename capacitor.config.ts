/**
 * Capacitor configuration for packaging DRAVYRON RACING into an Android APK / AAB
 * with persistent native storage and the official Google Mobile Ads SDK bridge.
 *
 * Install Capacitor on your build machine with Android Studio:
 *   npm install @capacitor/core @capacitor/cli @capacitor/android
 *   npm run build
 *   npx cap add android
 *   npx cap sync android
 */
const config = {
  appId: 'com.dravyron.racing',
  appName: 'DRAVYRON RACING',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
