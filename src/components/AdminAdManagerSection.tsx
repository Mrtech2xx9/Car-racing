import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Code2,
  Copy,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { adManager, generateAndroidIntegrationSnippet } from '../game/adManager';
import { fetchAdminAdStats, updateAdminAdConfig } from '../game/catalogClient';
import {
  AdFormat,
  AdGenuineStats,
  AdPlacementId,
  DEFAULT_GLOBAL_AD_CONFIG,
  GlobalAdConfig,
  OFFICIAL_ADMOB_TEST_IDS,
} from '../game/types';

interface AdminAdManagerSectionProps {
  token: string;
  initialConfig?: GlobalAdConfig;
  onRefresh: () => Promise<void>;
  onOpenPublishTab: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminAdManagerSection({
  token,
  initialConfig,
  onRefresh,
  onOpenPublishTab,
  onSuccess,
  onError,
}: AdminAdManagerSectionProps) {
  const [cfg, setCfg] = useState<GlobalAdConfig>(initialConfig ?? DEFAULT_GLOBAL_AD_CONFIG);
  const [platformTab, setPlatformTab] = useState<'android' | 'stats' | 'sdk'>('android');
  const [stats, setStats] = useState<AdGenuineStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const nativeDetected = adManager.isAndroidNativeBridgeAvailable();

  const loadStats = async () => {
    try {
      const s = await fetchAdminAdStats(token);
      setStats(s);
    } catch {
      // ignore if stats endpoint unavailable
    }
  };

  useEffect(() => {
    void loadStats();
  }, [token]);

  const applyTestIds = () => {
    setCfg((prev) => {
      const nextPlacements = { ...prev.android.placements };
      (Object.keys(nextPlacements) as AdPlacementId[]).forEach((pid) => {
        const p = nextPlacements[pid];
        nextPlacements[pid] = {
          ...p,
          adUnitId: OFFICIAL_ADMOB_TEST_IDS[p.format],
        };
      });
      return {
        ...prev,
        android: {
          ...prev.android,
          testMode: true,
          appId: OFFICIAL_ADMOB_TEST_IDS.appId,
          placements: nextPlacements,
        },
      };
    });
    onSuccess('Loaded official Google AdMob test App ID and Ad Unit IDs (safe for development).');
  };

  const handleSaveDraft = async () => {
    setBusy(true);
    try {
      await updateAdminAdConfig(token, cfg);
      await onRefresh();
      onSuccess('Saved ad configuration to Draft. Live players are unchanged until you click PUBLISH TO ALL PLAYERS.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save ad configuration draft.');
    } finally {
      setBusy(false);
    }
  };

  const snippet = generateAndroidIntegrationSnippet(cfg.android.appId);

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const placementList = Object.values(cfg.android.placements);

  return (
    <div className="space-y-4">
      {/* Honesty & SDK Status Banner */}
      <div
        className={`rounded-xl border p-3 text-xs ${
          nativeDetected
            ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-100'
            : 'border-amber-500/35 bg-amber-950/30 text-amber-100'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            {nativeDetected ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            )}
            <div>
              <div className="font-bold">
                {nativeDetected
                  ? 'Android Native AdMob SDK Bridge Detected'
                  : 'Web Workspace — Android Google Mobile Ads SDK Not Active Here'}
              </div>
              <p className="mt-0.5 text-[11px] opacity-90">
                {nativeDetected
                  ? 'Live SDK callbacks are connected. Monetization only activates with approved production IDs and Test Mode turned off.'
                  : 'This project is currently a React/Vite web app (no Android/Gradle wrapper in this repo). Android AdMob settings are persisted, validated, and ready for the official Google Mobile Ads SDK wrapper. Zero fake impressions or fake revenue are ever generated.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              disabled={busy}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save Draft
            </button>
            <button
              onClick={onOpenPublishTab}
              className="rounded-lg border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
            >
              Go to Global Publish
            </button>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
        {[
          { id: 'android' as const, label: 'Google AdMob (Android)', Icon: Smartphone },
          { id: 'stats' as const, label: 'Genuine Events & Reporting', Icon: BarChart2 },
          { id: 'sdk' as const, label: 'Android SDK Integration', Icon: Code2 },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setPlatformTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              platformTab === id
                ? 'bg-amber-500 text-zinc-950'
                : 'border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* 1. ANDROID ADMOB TAB */}
      {platformTab === 'android' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Android AdMob Global Settings
              </h4>
              <button
                onClick={applyTestIds}
                className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20"
              >
                Use Official Google Test IDs
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 p-2.5 text-xs text-white">
                <input
                  type="checkbox"
                  checked={cfg.android.enabled}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, android: { ...p.android, enabled: e.target.checked } }))
                  }
                />
                Enable Android Ads
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5 text-xs text-amber-200">
                <input
                  type="checkbox"
                  checked={cfg.android.testMode}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, android: { ...p.android, testMode: e.target.checked } }))
                  }
                />
                Test Mode (Recommended)
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 p-2.5 text-xs text-white">
                <input
                  type="checkbox"
                  checked={cfg.android.consentRequired}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      android: { ...p.android, consentRequired: e.target.checked },
                    }))
                  }
                />
                Require UMP Consent
              </label>
              <label className="text-[11px] text-zinc-400">
                Max Content Rating
                <select
                  value={cfg.android.maxAdContentRating}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      android: {
                        ...p.android,
                        maxAdContentRating: e.target.value as 'G' | 'PG' | 'T',
                      },
                    }))
                  }
                  className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                >
                  <option value="G">G (General)</option>
                  <option value="PG">PG (Parental Guidance)</option>
                  <option value="T">T (Teen)</option>
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-[11px] text-zinc-400 sm:col-span-2">
                AdMob App ID (format: ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX)
                <input
                  value={cfg.android.appId}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, android: { ...p.android, appId: e.target.value } }))
                  }
                  className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 font-mono-tech text-xs text-white"
                />
              </label>
              <label className="text-[11px] text-zinc-400">
                Global Interstitial Cooldown (s)
                <input
                  type="number"
                  min={30}
                  max={900}
                  value={cfg.android.globalInterstitialCooldownSec}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      android: {
                        ...p.android,
                        globalInterstitialCooldownSec: Math.max(30, Number(e.target.value) || 120),
                      },
                    }))
                  }
                  className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 text-[11px] text-zinc-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cfg.android.tagForChildDirectedTreatment}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      android: { ...p.android, tagForChildDirectedTreatment: e.target.checked },
                    }))
                  }
                />
                COPPA Child-Directed Treatment
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cfg.android.tagForUnderAgeOfConsent}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      android: { ...p.android, tagForUnderAgeOfConsent: e.target.checked },
                    }))
                  }
                />
                Under Age of Consent (EEA)
              </label>
            </div>
          </div>

          {/* Rewarded Video Config */}
          <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
              Rewarded Video Configuration (Reward Granted Only After Official Callback)
            </h4>
            <div className="grid gap-2.5 sm:grid-cols-5">
              <label className="flex items-center gap-2 rounded border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white">
                <input
                  type="checkbox"
                  checked={cfg.reward.enabled}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, reward: { ...p.reward, enabled: e.target.checked } }))
                  }
                />
                Enabled
              </label>
              <label className="text-[11px] text-zinc-400">
                Reward Type
                <select
                  value={cfg.reward.rewardType}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      reward: { ...p.reward, rewardType: e.target.value as 'coins' | 'diamonds' },
                    }))
                  }
                  className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                >
                  <option value="coins">Coins</option>
                  <option value="diamonds">Diamonds</option>
                </select>
              </label>
              <label className="text-[11px] text-zinc-400">
                Amount
                <input
                  type="number"
                  min={1}
                  max={25000}
                  value={cfg.reward.rewardAmount}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      reward: { ...p.reward, rewardAmount: Math.max(1, Number(e.target.value) || 1500) },
                    }))
                  }
                  className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                />
              </label>
              <label className="text-[11px] text-zinc-400">
                Cooldown (s)
                <input
                  type="number"
                  min={15}
                  max={3600}
                  value={cfg.reward.cooldownSeconds}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      reward: { ...p.reward, cooldownSeconds: Math.max(15, Number(e.target.value) || 60) },
                    }))
                  }
                  className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                />
              </label>
              <label className="text-[11px] text-zinc-400">
                Daily Cap
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={cfg.reward.dailyCap}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      reward: { ...p.reward, dailyCap: Math.max(1, Math.min(30, Number(e.target.value) || 10)) },
                    }))
                  }
                  className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                />
              </label>
            </div>
          </div>

          {/* Per-Placement Controls */}
          <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Individual Ad Placements & Safe Zone Preview
            </h4>
            <div className="rounded-lg border border-red-500/30 bg-red-950/20 px-3 py-2 text-[11px] text-red-200 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
              Hard-blocked zones: Active racing, race countdown, steering wheel/buttons, brake, throttle, and nitro controls NEVER show ads.
            </div>
            <div className="space-y-2">
              {placementList.map((p) => (
                <div
                  key={p.id}
                  className="grid gap-2 rounded-lg border border-white/10 bg-black/30 p-3 sm:grid-cols-12 sm:items-center"
                >
                  <label className="flex items-center gap-2 text-xs font-semibold text-white sm:col-span-3">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={(e) =>
                        setCfg((prev) => ({
                          ...prev,
                          android: {
                            ...prev.android,
                            placements: {
                              ...prev.android.placements,
                              [p.id]: { ...p, enabled: e.target.checked },
                            },
                          },
                        }))
                      }
                    />
                    <span>{p.label}</span>
                  </label>
                  <select
                    value={p.format}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        android: {
                          ...prev.android,
                          placements: {
                            ...prev.android.placements,
                            [p.id]: { ...p, format: e.target.value as AdFormat },
                          },
                        },
                      }))
                    }
                    className="rounded border border-white/15 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200 sm:col-span-2"
                  >
                    {p.allowedFormats.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                  <input
                    value={p.adUnitId}
                    onChange={(e) =>
                      setCfg((prev) => ({
                        ...prev,
                        android: {
                          ...prev.android,
                          placements: {
                            ...prev.android.placements,
                            [p.id]: { ...p, adUnitId: e.target.value },
                          },
                        },
                      }))
                    }
                    placeholder="ca-app-pub-.../..."
                    className="rounded border border-white/15 bg-zinc-950 px-2 py-1 font-mono-tech text-[10px] text-white sm:col-span-4"
                  />
                  <label className="flex items-center gap-1 text-[10px] text-zinc-400 sm:col-span-3">
                    CD(s)
                    <input
                      type="number"
                      min={0}
                      max={1800}
                      value={p.cooldownSeconds}
                      onChange={(e) =>
                        setCfg((prev) => ({
                          ...prev,
                          android: {
                            ...prev.android,
                            placements: {
                              ...prev.android.placements,
                              [p.id]: { ...p, cooldownSeconds: Math.max(0, Number(e.target.value) || 0) },
                            },
                          },
                        }))
                      }
                      className="w-14 rounded border border-white/15 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-white"
                    />
                    {p.format === 'interstitial' && (
                      <>
                        Every
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={p.frequencyInterval}
                          onChange={(e) =>
                            setCfg((prev) => ({
                              ...prev,
                              android: {
                                ...prev.android,
                                placements: {
                                  ...prev.android.placements,
                                  [p.id]: {
                                    ...p,
                                    frequencyInterval: Math.max(1, Number(e.target.value) || 1),
                                  },
                                },
                              },
                            }))
                          }
                          className="w-10 rounded border border-white/15 bg-zinc-950 px-1 py-0.5 text-[11px] text-white"
                        />
                      </>
                    )}
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. GENUINE EVENTS & REPORTING TAB */}
      {platformTab === 'stats' && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Genuine SDK Event Telemetry (Zero Fake Data)
              </h4>
              <p className="mt-1 text-[11px] text-zinc-400">
                Displays only real events reported by connected Google AdMob callbacks. Revenue reporting requires server-side AdMob Reporting API credentials in environment variables (<code className="text-zinc-300">ADMOB_REPORTING_API_KEY</code> &amp; <code className="text-zinc-300">ADMOB_PUBLISHER_ID</code>) — never stored in frontend code.
              </p>
            </div>
            <button
              onClick={() => void loadStats()}
              className="rounded border border-white/15 p-1.5 text-zinc-300 hover:bg-white/10"
              title="Refresh Stats"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-white/10 bg-black/40 p-3">
              <div className="text-[10px] uppercase text-zinc-500">Impressions</div>
              <div className="mt-1 text-lg font-black text-white">{stats?.totalImpressions ?? 0}</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/40 p-3">
              <div className="text-[10px] uppercase text-zinc-500">Rewards Completed</div>
              <div className="mt-1 text-lg font-black text-emerald-300">
                {stats?.totalRewardsCompleted ?? 0}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/40 p-3">
              <div className="text-[10px] uppercase text-zinc-500">Load Failures</div>
              <div className="mt-1 text-lg font-black text-amber-300">{stats?.totalFailed ?? 0}</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/40 p-3">
              <div className="text-[10px] uppercase text-zinc-500">AdMob Revenue API</div>
              <div className="mt-1 text-xs font-bold text-zinc-300">
                {stats?.revenueReportingConnected ? 'Connected' : 'Not Connected'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. ANDROID SDK INTEGRATION SNIPPET */}
      {platformTab === 'sdk' && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Official Android Google Mobile Ads SDK Wrapper Reference
            </h4>
            <button
              onClick={() => void handleCopySnippet()}
              className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white hover:bg-white/10"
            >
              <Copy className="h-3 w-3" />
              {copied ? 'Copied!' : 'Copy Snippet'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-white/10 bg-black/60 p-3 font-mono-tech text-[11px] text-emerald-200">
            {snippet}
          </pre>
        </div>
      )}
    </div>
  );
}
