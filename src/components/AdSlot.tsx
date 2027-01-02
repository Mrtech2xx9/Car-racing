import { useEffect, useState } from 'react';
import { Gift, Loader2, PlayCircle } from 'lucide-react';
import { adManager } from '../game/adManager';
import { OFFICIAL_ADMOB_TEST_IDS } from '../game/types';

export type InlineAdPlacement =
  | 'main_menu_banner'
  | 'main_menu_native'
  | 'garage_native'
  | 'dealership_native'
  | 'pause_banner'
  | 'other_screens_banner';

interface AdSlotProps {
  placement: InlineAdPlacement;
  compact?: boolean;
  className?: string;
}

/**
 * Policy-safe Google AdMob-only advertisement slot.
 * - Delegates strictly to the official Android Google Mobile Ads SDK bridge (window.DravyronNativeAds).
 * - Renders nothing (null) in browser environments without the native SDK — zero fake ads or impressions.
 */
export function AdSlot({ placement, compact = false, className = '' }: AdSlotProps) {
  const [, setVersion] = useState(0);

  useEffect(() => adManager.subscribe(() => setVersion((v) => v + 1)), []);

  const config = adManager.getConfig();
  const isNative = adManager.isAndroidNativeBridgeAvailable();
  const consentGranted = adManager.hasConsent();

  const nativePlacement = config.android.placements[placement];
  const nativeActive =
    isNative &&
    config.android.enabled &&
    Boolean(nativePlacement?.enabled) &&
    (consentGranted || !config.android.consentRequired);

  useEffect(() => {
    if (!nativeActive || !nativePlacement) return;
    const bridge = window.DravyronNativeAds;
    if (!bridge?.showBanner) return;
    const adUnitId = config.android.testMode
      ? nativePlacement.format === 'adaptive_banner'
        ? OFFICIAL_ADMOB_TEST_IDS.adaptive_banner
        : nativePlacement.format === 'native'
          ? OFFICIAL_ADMOB_TEST_IDS.native
          : OFFICIAL_ADMOB_TEST_IDS.banner
      : nativePlacement.adUnitId;
    if (!adUnitId) return;

    void bridge.showBanner({
      placementId: placement,
      adUnitId,
      format: nativePlacement.format,
      position: placement === 'main_menu_banner' ? 'bottom' : 'inline',
    });

    return () => {
      bridge.hideBanner?.(placement);
    };
  }, [nativeActive, nativePlacement, config.android.testMode, placement]);

  if (!nativeActive) {
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      data-ad-placement={placement}
      className={`pointer-events-auto mx-auto w-full overflow-hidden rounded-lg border border-white/10 bg-zinc-950/90 px-2 py-1 ${
        compact ? 'max-w-xs' : 'max-w-2xl'
      } ${className}`}
    >
      <div className="mb-0.5 flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.18em] text-zinc-500">
        <span>Advertisement</span>
        {config.android.testMode && (
          <span className="text-amber-400/80">Test Ad</span>
        )}
      </div>
      <div
        className={`flex w-full items-center justify-center rounded bg-zinc-900/60 text-[10px] text-zinc-400 ${
          compact ? 'min-h-[42px]' : 'min-h-[50px]'
        }`}
      >
        <span>Google AdMob slot active ({nativePlacement?.format})</span>
      </div>
    </aside>
  );
}

interface RewardedAdButtonProps {
  playerKey: string;
  onRewardEarned: (reward: { rewardType: 'coins' | 'diamonds'; rewardAmount: number }) => void;
  className?: string;
}

/**
 * Optional Rewarded Video button that clearly states the exact configured reward
 * BEFORE the user chooses to watch. Grants rewards ONLY after the official Android
 * Google Mobile Ads reward callback completes AND the server verifies limits.
 */
export function RewardedAdButton({
  playerKey,
  onRewardEarned,
  className = '',
}: RewardedAdButtonProps) {
  const [, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [claimedThisView, setClaimedThisView] = useState(false);

  useEffect(() => adManager.subscribe(() => setVersion((v) => v + 1)), []);

  const config = adManager.getConfig();
  if (!config.reward.enabled || config.reward.rewardAmount <= 0) {
    return null;
  }

  const rewardText = `+${config.reward.rewardAmount.toLocaleString()} ${
    config.reward.rewardType === 'diamonds' ? 'Diamonds' : 'Coins'
  }`;

  const handleClick = async () => {
    if (busy || claimedThisView) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await adManager.requestRewardedVideo(playerKey);
      setFeedback({ ok: result.rewarded, text: result.message });
      if (result.rewarded && result.rewardType && result.rewardAmount) {
        setClaimedThisView(true);
        onRewardEarned({
          rewardType: result.rewardType,
          rewardAmount: result.rewardAmount,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      <button
        type="button"
        disabled={busy || claimedThisView}
        onClick={() => void handleClick()}
        className="btn-feedback flex w-full items-center justify-center gap-2 rounded-lg border border-sky-400/45 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : claimedThisView ? (
          <Gift className="h-4 w-4 text-emerald-300" />
        ) : (
          <PlayCircle className="h-4 w-4 text-sky-300" />
        )}
        <span>
          {claimedThisView
            ? `Bonus Claimed (${rewardText})`
            : busy
              ? 'Loading Rewarded Video...'
              : `Watch Ad for ${rewardText}`}
        </span>
      </button>
      {feedback && (
        <p
          role="status"
          className={`text-center text-[11px] leading-snug ${
            feedback.ok ? 'text-emerald-300' : 'text-amber-200/90'
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
