import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adManager, generateAndroidIntegrationSnippet } from './adManager';
import { DEFAULT_GLOBAL_AD_CONFIG, GlobalAdConfig, OFFICIAL_ADMOB_TEST_IDS } from './types';

function cloneConfig(): GlobalAdConfig {
  return JSON.parse(JSON.stringify(DEFAULT_GLOBAL_AD_CONFIG)) as GlobalAdConfig;
}

describe('DravyronAdManager', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    (globalThis as { window?: unknown }).window = {};
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, rewardType: 'coins', rewardAmount: 1500 }),
    }) as unknown as typeof fetch;
    adManager.setConsent(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as { window?: unknown }).window = originalWindow;
    globalThis.fetch = originalFetch;
  });

  it('honestly reports missing native Android AdMob bridge in web environment', () => {
    expect(adManager.isAndroidNativeBridgeAvailable()).toBe(false);
    const snap = adManager.getSnapshot();
    expect(snap.platform).toBe('web_browser');
    expect(snap.nativeSdkDetected).toBe(false);
  });

  it('validates official Google AdMob test ID formats', () => {
    expect(OFFICIAL_ADMOB_TEST_IDS.appId).toMatch(/^ca-app-pub-\d+~\d+$/);
    expect(OFFICIAL_ADMOB_TEST_IDS.banner).toMatch(/^ca-app-pub-\d+\/\d+$/);
    expect(OFFICIAL_ADMOB_TEST_IDS.adaptive_banner).toMatch(/^ca-app-pub-\d+\/\d+$/);
    expect(OFFICIAL_ADMOB_TEST_IDS.interstitial).toMatch(/^ca-app-pub-\d+\/\d+$/);
    expect(OFFICIAL_ADMOB_TEST_IDS.rewarded).toMatch(/^ca-app-pub-\d+\/\d+$/);
    expect(OFFICIAL_ADMOB_TEST_IDS.native).toMatch(/^ca-app-pub-\d+\/\d+$/);
    expect(OFFICIAL_ADMOB_TEST_IDS.app_open).toMatch(/^ca-app-pub-\d+\/\d+$/);
  });

  it('refuses to grant fake rewards when native SDK bridge is absent', async () => {
    const cfg = cloneConfig();
    cfg.android.enabled = true;
    await adManager.applyConfig(cfg);

    const res = await adManager.requestRewardedVideo('PlayerOne');
    expect(res.rewarded).toBe(false);
    expect(res.message.toLowerCase()).toContain('not available');
    expect(globalThis.fetch).not.toHaveBeenCalledWith(
      '/api/ads/reward-claim',
      expect.anything()
    );
  });

  it('strictly blocks interstitials during active racing or countdown', async () => {
    const mockBridge = {
      initialize: vi.fn().mockResolvedValue({ ok: true }),
      loadAd: vi.fn().mockResolvedValue({ ok: true }),
      showInterstitial: vi.fn().mockResolvedValue({ shown: true, closed: true }),
      showRewarded: vi.fn().mockResolvedValue({ shown: false, rewarded: false }),
      showAppOpen: vi.fn().mockResolvedValue({ shown: false }),
    };
    (globalThis as { window?: unknown }).window = { DravyronNativeAds: mockBridge };

    const cfg = cloneConfig();
    cfg.android.enabled = true;
    cfg.android.placements.race_results_interstitial.frequencyInterval = 1;
    await adManager.applyConfig(cfg);

    expect(
      adManager.canShowInterstitial('race_results_interstitial', {
        isActivelyRacing: true,
        isCountdownActive: false,
      }).allowed
    ).toBe(false);

    expect(
      adManager.canShowInterstitial('race_results_interstitial', {
        isActivelyRacing: false,
        isCountdownActive: true,
      }).allowed
    ).toBe(false);
  });

  it('blocks interstitials when user privacy consent is denied', async () => {
    const mockBridge = {
      initialize: vi.fn().mockResolvedValue({ ok: true }),
      loadAd: vi.fn().mockResolvedValue({ ok: true }),
      showInterstitial: vi.fn().mockResolvedValue({ shown: true, closed: true }),
      showRewarded: vi.fn().mockResolvedValue({ shown: false, rewarded: false }),
      showAppOpen: vi.fn().mockResolvedValue({ shown: false }),
    };
    (globalThis as { window?: unknown }).window = { DravyronNativeAds: mockBridge };

    const cfg = cloneConfig();
    cfg.android.enabled = true;
    cfg.android.consentRequired = true;
    await adManager.applyConfig(cfg);
    adManager.setConsent(false);

    const check = adManager.canShowInterstitial('career_interstitial', {
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    expect(check.allowed).toBe(false);
    expect(check.reason.toLowerCase()).toContain('consent');
  });

  it('enforces frequency interval, cooldown, and never crashes on bridge errors', async () => {
    const mockBridge = {
      initialize: vi.fn().mockResolvedValue({ ok: true }),
      loadAd: vi.fn().mockResolvedValue({ ok: true }),
      showInterstitial: vi
        .fn()
        .mockResolvedValueOnce({ shown: true, closed: true })
        .mockRejectedValueOnce(new Error('No fill')),
      showRewarded: vi.fn().mockResolvedValue({ shown: false, rewarded: false }),
      showAppOpen: vi.fn().mockResolvedValue({ shown: false }),
    };
    (globalThis as { window?: unknown }).window = { DravyronNativeAds: mockBridge };

    const cfg = cloneConfig();
    cfg.android.enabled = true;
    cfg.android.globalInterstitialCooldownSec = 120;
    cfg.android.placements.race_results_interstitial.frequencyInterval = 2;
    cfg.android.placements.race_results_interstitial.cooldownSeconds = 120;
    await adManager.applyConfig(cfg);

    // Completion #1 -> skipped by frequency interval (1 % 2 !== 0)
    const first = await adManager.tryShowPostRaceInterstitial({
      isCareer: false,
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    expect(first.shown).toBe(false);

    // Completion #2 -> shown!
    const second = await adManager.tryShowPostRaceInterstitial({
      isCareer: false,
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    expect(second.shown).toBe(true);

    // Advance only 30s -> still blocked by cooldown even on eligible interval #4
    vi.advanceTimersByTime(30_000);
    await adManager.tryShowPostRaceInterstitial({
      isCareer: false,
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    const cooldownRes = await adManager.tryShowPostRaceInterstitial({
      isCareer: false,
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    expect(cooldownRes.shown).toBe(false);
    expect(cooldownRes.reason.toLowerCase()).toContain('cooldown');

    // Advance past cooldown -> bridge throws, manager handles gracefully without crashing
    vi.advanceTimersByTime(130_000);
    await adManager.tryShowPostRaceInterstitial({
      isCareer: false,
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    const errRes = await adManager.tryShowPostRaceInterstitial({
      isCareer: false,
      isActivelyRacing: false,
      isCountdownActive: false,
    });
    expect(errRes.shown).toBe(false);
    expect(errRes.reason).toBe('No fill');
  });

  it('generates Android integration snippet containing configured App ID and reward callback rule', () => {
    const snippet = generateAndroidIntegrationSnippet('ca-app-pub-1234567890123456~9876543210');
    expect(snippet).toContain('play-services-ads');
    expect(snippet).toContain('user-messaging-platform');
    expect(snippet).toContain('ca-app-pub-1234567890123456~9876543210');
    expect(snippet).toContain('OnUserEarnedRewardListener');
  });
});
