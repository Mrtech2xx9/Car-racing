import {
  AdFormat,
  AdPlacementId,
  DEFAULT_GLOBAL_AD_CONFIG,
  GlobalAdConfig,
  OFFICIAL_ADMOB_TEST_IDS,
} from './types';

/**
 * Typed bridge contract exposed by an Android Studio / Capacitor native wrapper
 * implementing the official Google Mobile Ads SDK (`com.google.android.gms:play-services-ads`).
 */
export interface DravyronNativeAdsBridge {
  initialize: (options: {
    appId: string;
    testMode: boolean;
    maxAdContentRating: 'G' | 'PG' | 'T';
    tagForChildDirectedTreatment: boolean;
    tagForUnderAgeOfConsent: boolean;
    consentRequired: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  loadAd: (options: {
    placementId: AdPlacementId;
    format: AdFormat;
    adUnitId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  showInterstitial: (options: {
    placementId: AdPlacementId;
    adUnitId: string;
  }) => Promise<{ shown: boolean; closed: boolean; error?: string }>;
  showRewarded: (options: {
    placementId: AdPlacementId;
    adUnitId: string;
  }) => Promise<{ shown: boolean; rewarded: boolean; rewardAmount?: number; rewardType?: string; error?: string }>;
  showAppOpen: (options: { adUnitId: string }) => Promise<{ shown: boolean; error?: string }>;
  showBanner?: (options: { placementId: AdPlacementId; adUnitId: string; format: AdFormat; position: 'bottom' | 'inline' }) => Promise<{ ok: boolean }>;
  hideBanner?: (placementId: AdPlacementId) => void;
}

declare global {
  interface Window {
    DravyronNativeAds?: DravyronNativeAdsBridge;
  }
}

export type AdLoadStatus = 'idle' | 'sdk_missing' | 'disabled' | 'loading' | 'ready' | 'showing' | 'error' | 'cooldown';

export interface AdManagerSnapshot {
  platform: 'android_native' | 'web_browser';
  nativeSdkDetected: boolean;
  consentGranted: boolean;
  interstitialsShownSession: number;
  statusByPlacement: Record<string, AdLoadStatus>;
  lastError: string | null;
}

const CONSENT_STORAGE_KEY = 'dravyron_ad_consent_v1';

class DravyronAdManager {
  private config: GlobalAdConfig = DEFAULT_GLOBAL_AD_CONFIG;
  private initialized = false;
  private consentGranted = true;
  private sessionInterstitials = 0;
  private raceCompletions = 0;
  private careerCompletions = 0;
  private lastGlobalInterstitialMs = 0;
  private lastShownByPlacement = new Map<string, number>();
  private statusByPlacement = new Map<string, AdLoadStatus>();
  private lastError: string | null = null;
  private listeners = new Set<() => void>();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // listener errors never break adManager
      }
    }
  }

  constructor() {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(CONSENT_STORAGE_KEY) : null;
      if (saved === 'denied') this.consentGranted = false;
      if (saved === 'granted') this.consentGranted = true;
    } catch {
      // ignore storage errors
    }
  }

  public isAndroidNativeBridgeAvailable(): boolean {
    return typeof window !== 'undefined' && typeof window.DravyronNativeAds?.showRewarded === 'function';
  }

  public getConfig(): GlobalAdConfig {
    return this.config;
  }

  public setConsent(granted: boolean): void {
    this.consentGranted = granted;
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, granted ? 'granted' : 'denied');
    } catch {
      // ignore storage errors
    }
    this.notify();
  }

  public hasConsent(): boolean {
    return this.consentGranted;
  }

  public async bootstrapNativeAdsIfNeeded(): Promise<void> {
    if (!this.isAndroidNativeBridgeAvailable()) return;
    if (this.initialized && this.config.android.enabled) return;
    const fallbackCfg: GlobalAdConfig = JSON.parse(JSON.stringify(DEFAULT_GLOBAL_AD_CONFIG)) as GlobalAdConfig;
    fallbackCfg.android.enabled = true;
    fallbackCfg.android.testMode = true;
    await this.applyConfig(fallbackCfg);
  }

  public async applyConfig(cfg: GlobalAdConfig | null | undefined): Promise<void> {
    if (!cfg) return;
    this.config = cfg;
    if (this.isAndroidNativeBridgeAvailable() && cfg.android.enabled) {
      try {
        const res = await window.DravyronNativeAds!.initialize({
          appId: cfg.android.testMode ? OFFICIAL_ADMOB_TEST_IDS.appId : cfg.android.appId,
          testMode: cfg.android.testMode,
          maxAdContentRating: cfg.android.maxAdContentRating,
          tagForChildDirectedTreatment: cfg.android.tagForChildDirectedTreatment,
          tagForUnderAgeOfConsent: cfg.android.tagForUnderAgeOfConsent,
          consentRequired: cfg.android.consentRequired,
        });
        this.initialized = res.ok;
        if (!res.ok) this.lastError = res.error || 'Native AdMob initialization failed.';
      } catch (err) {
        this.initialized = false;
        this.lastError = err instanceof Error ? err.message : 'AdMob bridge error.';
      }
    }
    this.notify();
  }

  private async reportGenuineEvent(
    placementId: AdPlacementId,
    eventType: 'loaded' | 'impression' | 'failed' | 'closed' | 'reward_completed',
    format: AdFormat,
    platform: 'android' | 'web'
  ): Promise<void> {
    try {
      await fetch('/api/ads/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ placementId, eventType, format, platform }),
      });
    } catch {
      // telemetry never breaks gameplay
    }
  }

  public canShowInterstitial(
    placementId: 'career_interstitial' | 'race_results_interstitial',
    opts: { isActivelyRacing: boolean; isCountdownActive: boolean }
  ): { allowed: boolean; reason: string } {
    // Hard UX policy: NEVER interrupt active racing or countdowns
    if (opts.isActivelyRacing || opts.isCountdownActive) {
      return { allowed: false, reason: 'Blocked during active race/countdown.' };
    }
    if (!this.consentGranted && this.config.android.consentRequired) {
      return { allowed: false, reason: 'User ad consent not granted.' };
    }
    if (!this.isAndroidNativeBridgeAvailable()) {
      return { allowed: false, reason: 'Android AdMob SDK bridge not detected in browser.' };
    }
    if (!this.config.android.enabled) {
      return { allowed: false, reason: 'Android ads disabled by Admin.' };
    }
    const p = this.config.android.placements[placementId];
    if (!p || !p.enabled) {
      return { allowed: false, reason: 'Placement disabled by Admin.' };
    }
    if (this.sessionInterstitials >= this.config.android.maxInterstitialsPerSession) {
      return { allowed: false, reason: 'Session interstitial cap reached.' };
    }
    const now = Date.now();
    if (now - this.lastGlobalInterstitialMs < this.config.android.globalInterstitialCooldownSec * 1000) {
      return { allowed: false, reason: 'Global interstitial cooldown active.' };
    }
    const lastPlace = this.lastShownByPlacement.get(placementId) ?? 0;
    if (now - lastPlace < p.cooldownSeconds * 1000) {
      return { allowed: false, reason: 'Placement cooldown active.' };
    }
    const count = placementId === 'career_interstitial' ? this.careerCompletions : this.raceCompletions;
    const interval = Math.max(1, p.frequencyInterval || 1);
    if (count % interval !== 0) {
      return { allowed: false, reason: `Frequency cap (${count}/${interval}).` };
    }
    return { allowed: true, reason: 'Eligible' };
  }

  public async tryShowPostRaceInterstitial(opts: {
    isCareer: boolean;
    isActivelyRacing: boolean;
    isCountdownActive: boolean;
  }): Promise<{ shown: boolean; reason: string }> {
    const placementId = opts.isCareer ? 'career_interstitial' : 'race_results_interstitial';
    if (opts.isCareer) this.careerCompletions++;
    else this.raceCompletions++;

    const check = this.canShowInterstitial(placementId, opts);
    if (!check.allowed) return { shown: false, reason: check.reason };

    const p = this.config.android.placements[placementId];
    const unitId = this.config.android.testMode ? OFFICIAL_ADMOB_TEST_IDS.interstitial : p.adUnitId;
    if (!unitId) return { shown: false, reason: 'No ad unit ID configured.' };

    this.statusByPlacement.set(placementId, 'showing');
    try {
      const res = await window.DravyronNativeAds!.showInterstitial({ placementId, adUnitId: unitId });
      if (res.shown) {
        const now = Date.now();
        this.lastGlobalInterstitialMs = now;
        this.lastShownByPlacement.set(placementId, now);
        this.sessionInterstitials++;
        this.statusByPlacement.set(placementId, 'idle');
        void this.reportGenuineEvent(placementId, 'impression', 'interstitial', 'android');
        if (res.closed) void this.reportGenuineEvent(placementId, 'closed', 'interstitial', 'android');
        return { shown: true, reason: 'Shown via official native SDK.' };
      }
      this.statusByPlacement.set(placementId, 'error');
      this.lastError = res.error || 'Interstitial failed to display.';
      void this.reportGenuineEvent(placementId, 'failed', 'interstitial', 'android');
      return { shown: false, reason: this.lastError };
    } catch (err) {
      this.statusByPlacement.set(placementId, 'error');
      this.lastError = err instanceof Error ? err.message : 'Interstitial error.';
      void this.reportGenuineEvent(placementId, 'failed', 'interstitial', 'android');
      return { shown: false, reason: this.lastError };
    }
  }

  public async tryShowAppOpenAd(): Promise<{ shown: boolean; reason: string }> {
    if (!this.isAndroidNativeBridgeAvailable() || !this.config.android.enabled) {
      return { shown: false, reason: 'Native App Open SDK not active.' };
    }
    const p = this.config.android.placements.app_open_loading;
    if (!p?.enabled) return { shown: false, reason: 'App Open placement disabled.' };
    const now = Date.now();
    const last = this.lastShownByPlacement.get('app_open_loading') ?? 0;
    if (now - last < p.cooldownSeconds * 1000) return { shown: false, reason: 'Cooldown active.' };
    const unitId = this.config.android.testMode ? OFFICIAL_ADMOB_TEST_IDS.app_open : p.adUnitId;
    try {
      const res = await window.DravyronNativeAds!.showAppOpen({ adUnitId: unitId });
      if (res.shown) {
        this.lastShownByPlacement.set('app_open_loading', now);
        void this.reportGenuineEvent('app_open_loading', 'impression', 'app_open', 'android');
        return { shown: true, reason: 'App Open shown.' };
      }
      return { shown: false, reason: res.error || 'App Open not available.' };
    } catch (err) {
      return { shown: false, reason: err instanceof Error ? err.message : 'App Open error.' };
    }
  }

  /**
   * Triggers a real Rewarded Video via the native AdMob SDK bridge.
   * NEVER grants rewards unless the official SDK reward callback confirms completion
   * AND the server verifies cooldown + daily cap!
   */
  public async requestRewardedVideo(playerKey: string): Promise<{
    rewarded: boolean;
    rewardType?: 'coins' | 'diamonds';
    rewardAmount?: number;
    message: string;
  }> {
    if (!this.config.reward.enabled) {
      return { rewarded: false, message: 'Rewarded video ads are currently disabled by Admin.' };
    }
    if (!this.isAndroidNativeBridgeAvailable()) {
      return {
        rewarded: false,
        message:
          'Official Android Google Mobile Ads SDK is not available in this web preview. Rewarded videos only grant rewards after the real SDK reward callback inside the Android app.',
      };
    }
    if (!this.config.android.enabled || !this.config.android.placements.rewarded_bonus?.enabled) {
      return { rewarded: false, message: 'Android rewarded ad placement is disabled.' };
    }
    if (!this.consentGranted && this.config.android.consentRequired) {
      return { rewarded: false, message: 'Please accept ad privacy consent before watching a rewarded ad.' };
    }

    const p = this.config.android.placements.rewarded_bonus;
    const unitId = this.config.android.testMode ? OFFICIAL_ADMOB_TEST_IDS.rewarded : p.adUnitId;
    this.statusByPlacement.set('rewarded_bonus', 'loading');

    try {
      const sdkRes = await window.DravyronNativeAds!.showRewarded({
        placementId: 'rewarded_bonus',
        adUnitId: unitId,
      });
      if (!sdkRes.shown || !sdkRes.rewarded) {
        this.statusByPlacement.set('rewarded_bonus', sdkRes.error ? 'error' : 'idle');
        void this.reportGenuineEvent('rewarded_bonus', sdkRes.error ? 'failed' : 'closed', 'rewarded', 'android');
        return {
          rewarded: false,
          message: sdkRes.error || 'Video was closed before completion. No reward granted.',
        };
      }

      // Official reward callback completed -> verify server-side cooldown & daily cap before granting!
      const claimResp = await fetch('/api/ads/reward-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerKey,
          placementId: 'rewarded_bonus',
          sdkConfirmed: true,
        }),
      });
      const claimBody = (await claimResp.json().catch(() => ({}))) as {
        ok?: boolean;
        rewardType?: 'coins' | 'diamonds';
        rewardAmount?: number;
        error?: string;
      };
      if (!claimResp.ok || !claimBody.ok) {
        this.statusByPlacement.set('rewarded_bonus', 'cooldown');
        return { rewarded: false, message: claimBody.error || 'Reward claim limit reached.' };
      }

      this.lastShownByPlacement.set('rewarded_bonus', Date.now());
      this.statusByPlacement.set('rewarded_bonus', 'idle');
      return {
        rewarded: true,
        rewardType: claimBody.rewardType,
        rewardAmount: claimBody.rewardAmount,
        message: `Reward earned: +${(claimBody.rewardAmount || 0).toLocaleString()} ${claimBody.rewardType === 'diamonds' ? 'Diamonds' : 'Coins'}!`,
      };
    } catch (err) {
      this.statusByPlacement.set('rewarded_bonus', 'error');
      this.lastError = err instanceof Error ? err.message : 'Rewarded video failed.';
      void this.reportGenuineEvent('rewarded_bonus', 'failed', 'rewarded', 'android');
      return { rewarded: false, message: this.lastError };
    }
  }

  public getSnapshot(): AdManagerSnapshot {
    const nativeDetected = this.isAndroidNativeBridgeAvailable();
    const statusObj: Record<string, AdLoadStatus> = {};
    for (const key of Object.keys(this.config.android.placements)) {
      statusObj[key] =
        this.statusByPlacement.get(key) ??
        (!this.config.android.enabled
          ? 'disabled'
          : nativeDetected
            ? 'ready'
            : 'sdk_missing');
    }
    return {
      platform: nativeDetected ? 'android_native' : 'web_browser',
      nativeSdkDetected: nativeDetected,
      consentGranted: this.consentGranted,
      interstitialsShownSession: this.sessionInterstitials,
      statusByPlacement: statusObj,
      lastError: this.lastError,
    };
  }
}

export const adManager = new DravyronAdManager();

/**
 * Ensures JS wrappers (window.DravyronNativeStorage & window.DravyronNativeAds)
 * exist whenever Android WebView has attached window.DravyronAndroidNative.
 */
export function ensureAndroidBridgeGlobals(): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as Record<string, unknown>;
  const native = win.DravyronAndroidNative as Record<string, (...args: unknown[]) => unknown> | undefined;
  if (!native) return;

  if (!win.__dravyronNativeResolve) {
    const cbs: Record<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }> = {};
    let seq = 1;
    win.__dravyronNativeResolve = (id: string, payload: unknown) => {
      const cb = cbs[id];
      if (cb) {
        delete cbs[id];
        cb.resolve(payload);
      }
    };
    win.__dravyronNativeReject = (id: string, msg?: string) => {
      const cb = cbs[id];
      if (cb) {
        delete cbs[id];
        cb.reject(new Error(msg || 'Native error'));
      }
    };
    const callNative = (fn: string, args: unknown) =>
      new Promise((resolve, reject) => {
        const id = String(seq++);
        cbs[id] = { resolve, reject };
        native[fn](id, JSON.stringify(args || {}));
      });

    if (!win.DravyronNativeStorage) {
      win.DravyronNativeStorage = {
        savePlayerData: (playerKey: string, jsonPayload: string) =>
          Promise.resolve({ ok: Boolean(native.savePlayerDataSync(playerKey, jsonPayload)) }),
        loadPlayerData: (playerKey: string) =>
          Promise.resolve((native.loadPlayerDataSync(playerKey) as string | null) || null),
        setActivePlayerKey: (playerKey: string) => {
          native.setActivePlayerKeySync(playerKey);
          return Promise.resolve();
        },
        getActivePlayerKey: () =>
          Promise.resolve((native.getActivePlayerKeySync() as string | null) || null),
        listPlayerKeys: () =>
          Promise.resolve(JSON.parse(String(native.listPlayerKeysSync() || '[]'))),
      };
    }

    if (!win.DravyronNativeAds) {
      win.DravyronNativeAds = {
        initialize: (opts: unknown) => callNative('adsInitialize', opts),
        loadAd: () => Promise.resolve({ ok: true }),
        showInterstitial: (opts: unknown) => callNative('adsShowInterstitial', opts),
        showRewarded: (opts: unknown) => callNative('adsShowRewarded', opts),
        showAppOpen: (opts: unknown) => callNative('adsShowAppOpen', opts),
        showBanner: (opts: unknown) => callNative('adsShowBanner', opts),
        hideBanner: (placementId: string) => native.adsHideBanner?.(String(placementId || '')),
      };
    }
  }
}

/** Ready-to-integrate Android native wrapper snippet for Android Studio / Capacitor. */
export function generateAndroidIntegrationSnippet(appId: string): string {
  const safeId = appId || OFFICIAL_ADMOB_TEST_IDS.appId;
  return `// 1. android/app/build.gradle (dependencies)
implementation 'com.google.android.gms:play-services-ads:23.6.0'
implementation 'com.google.android.ump:user-messaging-platform:3.1.0'

<!-- 2. android/app/src/main/AndroidManifest.xml (<application>) -->
<meta-data
    android:name="com.google.android.gms.ads.APPLICATION_ID"
    android:value="${safeId}" />

// 3. Expose window.DravyronNativeAds via WebView JavascriptInterface or Capacitor Plugin
//    implementing: initialize, loadAd, showInterstitial, showRewarded, showAppOpen, showBanner, hideBanner.
//    Only resolve rewarded=true INSIDE Google Mobile Ads OnUserEarnedRewardListener callback.`;
}
