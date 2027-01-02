import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CarFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cog,
  Crosshair,
  Crown,
  Diamond,
  Disc,
  Gauge,
  History,
  Home,
  Lock,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Settings,
  Shield,
  ShoppingCart,
  SprayCan,
  Star,
  Timer,
  Trophy,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { isCarOwned, resolveStarterCar } from '../game/carOwnership';
import { PurchaseRecord } from '../game/playerProfile';
import { AdSlot } from './AdSlot';
import {
  BodyKitStyle,
  CAR_CATEGORIES,
  CAR_PAINT_OPTIONS,
  CarCustomization,
  CarDecalStyle,
  CarModelSpec,
  CarUpgrades,
  CUSTOMIZATION_PRICES,
  FULL_PERFORMANCE_PACKAGE_COST,
  PaintFinish,
  SpoilerStyle,
  UPGRADE_PRICES,
  WheelMapping,
  WheelStyle,
} from '../game/types';
import {
  UPGRADE_PART_KEYS,
  UPGRADE_PART_META,
  UpgradeProgressionPolicy,
  computeExpectedUpgradeGain,
  computePhysicsUpgradeEffects,
  computeUpgradeStepCost,
  resolveCarMaxLevel,
} from '../game/upgradeProgression';

export type GarageSection = 'garage' | 'dealership' | 'upgrade' | 'customize' | 'paint';

interface PlayerGaragePanelProps {
  initialSection?: GarageSection;
  cars: CarModelSpec[];
  ownedCarIds: string[];
  starterCarId?: string | null;
  activeCar: CarModelSpec | null;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  credits: number;
  diamonds: number;
  playerName: string;
  playerLevel: number;
  xp?: number;
  nextXp?: number;
  xpPct: number;
  damagePct: number;
  availableNodes: string[];
  wheelMapping: WheelMapping;
  purchaseHistory: PurchaseRecord[];
  loadingCar: boolean;
  loadProgress: number | null;
  carError: string | null;
  onSelectCar: (spec: CarModelSpec) => void;
  onPurchaseCar: (spec: CarModelSpec) => boolean;
  onRotateGarage: (deltaRad: number) => void;
  onSetCameraPreset: (preset: 'orbit' | 'hero' | 'front' | 'rear' | 'side') => void;
  onZoomGarage: (delta: number) => void;
  onChangeCustomization: (next: CarCustomization, cost?: number, label?: string) => boolean;
  onUpgradePart: (part: keyof CarUpgrades, cost: number) => boolean | Promise<boolean>;
  onBuyFullPackage: () => boolean;
  onRepairCar: () => void;
  onApplyWheelMapping: (mapping: WheelMapping) => void;
  onHome: () => void;
  onOpenSettings: () => void;
  onOpenLeaderboard: () => void;
  onOpenCurrency?: () => void;
  upgradePolicy?: UpgradeProgressionPolicy | null;
}

const RIM_COLORS = [
  { name: 'Chrome', hex: '#e2e8f0' },
  { name: 'Gold', hex: '#d4af37' },
  { name: 'Bronze', hex: '#b45309' },
  { name: 'Obsidian', hex: '#18181b' },
  { name: 'Racing Red', hex: '#dc2626' },
  { name: 'Electric Blue', hex: '#2563eb' },
];

const NEON_COLORS = [
  { name: 'None', hex: '' },
  { name: 'Electric Blue', hex: '#00d2ff' },
  { name: 'Racing Red', hex: '#ff2233' },
  { name: 'Gold', hex: '#facc15' },
  { name: 'Emerald', hex: '#10b981' },
  { name: 'Violet', hex: '#a855f7' },
];

const RARITY_BAR_STYLE: Record<string, string> = {
  COMMON: 'bg-zinc-700 text-zinc-100',
  UNCOMMON: 'bg-emerald-700 text-white',
  RARE: 'bg-blue-700 text-white',
  EPIC: 'bg-purple-700 text-white',
  LEGENDARY: 'bg-amber-600 text-zinc-950',
};

const RARITY_CHIP_TEXT: Record<string, string> = {
  COMMON: 'text-zinc-300',
  UNCOMMON: 'text-emerald-300',
  RARE: 'text-sky-300',
  EPIC: 'text-fuchsia-300',
  LEGENDARY: 'text-amber-300',
};

/** Pure flat-vector sports car icon without SVG gradients or filters for glitch-free WebGL compositing */
function CarThumbnailSvg({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 180 76" className="h-full w-full" aria-hidden="true">
      <ellipse cx="92" cy="64" rx="70" ry="6.5" fill="rgba(0,0,0,0.68)" />
      <path d="M142 29 L161 24 L164 28 L145 34 Z" fill="#18181b" stroke="#52525b" strokeWidth="1" />
      <path
        d="M14 52 C16 44 26 39 46 35 L72 24 C86 19 109 19 128 26 L154 36 C163 39 167 45 166 53 L156 57 L20 57 Z"
        fill={color}
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.1"
      />
      <path
        d="M44 36 L73 25 C87 20 107 20 124 26 L108 29 C86 27 65 30 44 36 Z"
        fill="rgba(255,255,255,0.26)"
      />
      <path
        d="M57 35 L77 25 C92 22 108 22 121 27 L128 34 L75 36 Z"
        fill="#1e293b"
        stroke="rgba(186,230,253,0.4)"
        strokeWidth="0.9"
      />
      <path d="M98 40 L124 37 L120 48 L96 49 Z" fill="#09090b" opacity="0.72" />
      <path d="M16 49 L40 48 L44 55 L19 55 Z" fill="#09090b" opacity="0.82" />
      <path d="M22 43 L42 40 L37 45 L21 46 Z" fill="#e0f2fe" />
      <path d="M24 44 L39 42" stroke="#38bdf8" strokeWidth="1.2" />
      <circle cx="52" cy="54" r="11.5" fill="#09090b" stroke="#27272a" strokeWidth="2.5" />
      <circle cx="52" cy="54" r="7" fill="#18181b" stroke="#a1a1aa" strokeWidth="1.4" />
      <path d="M52 47 V61 M45 54 H59 M47 49 L57 59 M57 49 L47 59" stroke="#d4d4d8" strokeWidth="1" />
      <circle cx="52" cy="54" r="2.2" fill="#facc15" />
      <circle cx="136" cy="53" r="12" fill="#09090b" stroke="#27272a" strokeWidth="2.5" />
      <circle cx="136" cy="53" r="7.5" fill="#18181b" stroke="#a1a1aa" strokeWidth="1.4" />
      <path d="M136 45.5 V60.5 M128.5 53 H143.5 M130.5 47.5 L141.5 58.5 M141.5 47.5 L130.5 58.5" stroke="#d4d4d8" strokeWidth="1" />
      <circle cx="136" cy="53" r="2.2" fill="#facc15" />
    </svg>
  );
}

function StatRow({
  icon,
  label,
  valueText,
  pct,
}: {
  icon: ReactNode;
  label: string;
  valueText: string;
  pct: number;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold text-zinc-100">
          <span className="flex h-4 w-4 items-center justify-center rounded-full border border-white/25 bg-zinc-900 text-zinc-100">
            {icon}
          </span>
          {label}
        </span>
        <span className="font-mono-tech font-bold text-white">{valueText}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800 ring-1 ring-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-400 to-yellow-200 transition-all"
          style={{ width: `${Math.max(8, Math.min(100, pct))}%` }}
        />
      </div>
    </div>
  );
}

export function PlayerGaragePanel({
  initialSection = 'garage',
  cars,
  ownedCarIds,
  starterCarId = null,
  activeCar,
  customization,
  upgrades,
  credits,
  diamonds,
  playerName,
  playerLevel,
  xp = 0,
  nextXp = 1200,
  xpPct,
  damagePct,
  availableNodes,
  wheelMapping,
  purchaseHistory,
  loadingCar,
  loadProgress,
  carError,
  onSelectCar,
  onPurchaseCar,
  onRotateGarage,
  onSetCameraPreset,
  onZoomGarage,
  onChangeCustomization,
  onUpgradePart,
  onBuyFullPackage,
  onRepairCar,
  onApplyWheelMapping,
  onHome,
  onOpenSettings,
  onOpenLeaderboard,
  onOpenCurrency,
  upgradePolicy = null,
}: PlayerGaragePanelProps) {
  const [section, setSection] = useState<GarageSection>(initialSection);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [confirmCar, setConfirmCar] = useState<CarModelSpec | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showWheels, setShowWheels] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [mobileStatsOpen, setMobileStatsOpen] = useState(true);
  const [upgradingPart, setUpgradingPart] = useState<keyof CarUpgrades | null>(null);
  const [plateDraft, setPlateDraft] = useState(customization.plateText || 'DRAVYRON');
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragXRef = useRef<number | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const resolvedStarterId = useMemo(
    () => starterCarId || resolveStarterCar(cars)?.id || null,
    [cars, starterCarId]
  );

  const visibleCars = useMemo(() => {
    let list = cars;
    if (section === 'dealership' && categoryFilter !== 'All') {
      list = cars.filter((c) => c.category === categoryFilter);
    }
    return list;
  }, [cars, section, categoryFilter]);

  const currentCar = activeCar || visibleCars[0] || null;
  const isRestricted = currentCar?.ownershipMode === 'restricted';
  const isOwned = isCarOwned(currentCar, ownedCarIds, resolvedStarterId);
  const isStarterSelected = Boolean(currentCar && resolvedStarterId && currentCar.id === resolvedStarterId);
  const carPrice = isStarterSelected ? 0 : Math.max(0, currentCar?.price ?? 0);
  const rarity = currentCar?.rarity ?? 'RARE';
  const stars = currentCar?.stars ?? 3;

  // Keep the selected car card always visible in the horizontal carousel
  useEffect(() => {
    if (!currentCar?.id) return;
    const el = cardRefs.current[currentCar.id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [currentCar?.id, visibleCars.length]);

  const physicsEffects = computePhysicsUpgradeEffects(
    upgrades,
    currentCar?.topSpeed ?? 7,
    currentCar?.upgradeConfig,
    upgradePolicy,
    currentCar?.baseTopSpeedKmh
  );
  const topSpeedKmh = currentCar ? physicsEffects.projectedTopSpeedKmh : 0;
  const maxAllowedSpeedKmh = currentCar ? physicsEffects.maxSpeedKmh : 0;
  const accelSec = currentCar
    ? Math.max(
        1.6,
        5.8 -
          (currentCar.acceleration ?? 7) * 0.34 -
          (physicsEffects.engineMult - 1) * 1.4 -
          (physicsEffects.turboMult - 1) * 1.3 -
          (physicsEffects.gearboxMult - 1) * 0.9
      ).toFixed(1)
    : '0.0';
  const handlingPct = currentCar
    ? Math.min(
        99,
        Math.round(
          45 +
            (currentCar.handling ?? 7) * 4.5 +
            (physicsEffects.tireMult - 1) * 35 +
            (physicsEffects.suspMult - 1) * 28
        )
      )
    : 0;
  const brakingPct = currentCar
    ? Math.min(
        99,
        Math.round(
          45 +
            (currentCar.braking ?? currentCar.handling ?? 7) * 4.4 +
            (physicsEffects.brakeMult - 1) * 38
        )
      )
    : 0;
  const totalUpgradeLevels =
    (upgrades.engine - 1) +
    (upgrades.turbo - 1) +
    (upgrades.brakes - 1) +
    (upgrades.tires - 1) +
    (upgrades.suspension - 1) +
    (upgrades.gearbox - 1) +
    (upgrades.ecu - 1);
  const overallRating = currentCar
    ? Math.round(
        (currentCar.performanceRating ??
          ((currentCar.topSpeed ?? 7) +
            (currentCar.acceleration ?? 7) +
            (currentCar.handling ?? 7) +
            (currentCar.braking ?? 7)) *
            23) +
          totalUpgradeLevels * 4.5
      )
    : 0;
  const ratingGrade = overallRating >= 850 ? 'S' : overallRating >= 680 ? 'A' : overallRating >= 480 ? 'B' : 'C';

  const flash = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice(null), 2600);
  };

  const handleConfirmPurchase = () => {
    if (!confirmCar) return;
    const ok = onPurchaseCar(confirmCar);
    if (ok) {
      flash('ok', `Purchased ${confirmCar.name}! Added to your garage.`);
      onSelectCar(confirmCar);
    } else {
      flash('err', `Insufficient Coins for ${confirmCar.name}. Win races to earn more!`);
    }
    setConfirmCar(null);
  };

  const scrollCarousel = (dir: number) => {
    carouselRef.current?.scrollBy({ left: dir * 220, behavior: 'smooth' });
  };

  const handleStageDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    dragXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handleStageDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragXRef.current === null) return;
    const dx = e.clientX - dragXRef.current;
    dragXRef.current = e.clientX;
    onRotateGarage(dx * 0.0085);
  };
  const handleStageDragEnd = () => {
    dragXRef.current = null;
  };

  const navButtons: Array<{ id: GarageSection; label: string; shortLabel: string; icon: typeof CarFront }> = [
    { id: 'garage', label: 'GARAGE', shortLabel: 'GARAGE', icon: CarFront },
    { id: 'dealership', label: 'CAR DEALERSHIP', shortLabel: 'SHOP', icon: ShoppingCart },
    { id: 'upgrade', label: 'UPGRADE', shortLabel: 'UPGRADE', icon: Wrench },
    { id: 'customize', label: 'CUSTOMIZE', shortLabel: 'CUSTOM', icon: Palette },
    { id: 'paint', label: 'PAINT JOB', shortLabel: 'PAINT', icon: SprayCan },
  ];

  const upgradeList = UPGRADE_PART_KEYS.map((key) => ({
    key,
    title: UPGRADE_PART_META[key].title,
    desc: UPGRADE_PART_META[key].desc,
  }));

  return (
    <div className="safe-hud-insets pointer-events-none fixed inset-0 z-20 flex flex-col justify-between gap-1.5 overflow-hidden p-2 sm:p-3 [@media(max-height:520px)]:gap-1 [@media(max-height:520px)]:p-1.5">
      {/* Fallback backdrop image ONLY when no 3D GLB vehicles are available yet */}
      {cars.length === 0 && (
        <div
          className="pointer-events-none fixed inset-0 bg-cover bg-center opacity-35"
          style={{ backgroundImage: "url('/assets/aistudio/file_000000005f8c91fab93d522ba66b9167_a9742ee1.png')" }}
        />
      )}

      {/* Interactive 360° orbit drag layer confined cleanly to open 3D stage center */}
      <div
        onPointerDown={handleStageDragStart}
        onPointerMove={handleStageDragMove}
        onPointerUp={handleStageDragEnd}
        onPointerCancel={handleStageDragEnd}
        className="pointer-events-auto fixed inset-x-4 inset-y-16 z-0 cursor-grab active:cursor-grabbing md:inset-x-52 md:inset-y-14"
      />

      {/* TOP SHOWROOM HEADER */}
      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-zinc-950/95 px-2.5 py-1.5 shadow-xl">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/70 bg-gradient-to-br from-red-600 to-zinc-950 font-mono-tech text-xs font-black text-white">
            <CarFront className="h-4 w-4" />
          </div>
          <div className="hidden sm:block">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-xs font-bold text-white">{playerName}</span>
              <Crown className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            </div>
            <div className="text-[9px] text-zinc-300">Racing Level {playerLevel}</div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full bg-gradient-to-r from-amber-500 to-yellow-300" style={{ width: `${xpPct}%` }} />
              </div>
              <span className="font-mono-tech text-[9px] text-zinc-200">
                {xp.toLocaleString()}/{nextXp.toLocaleString()} XP
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-amber-400/55 shadow"
          />
          <div className="hidden font-display text-xl font-black italic tracking-[0.06em] text-zinc-100 md:block lg:text-3xl">
            DRAVYRON <span className="text-red-500">RACING</span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-zinc-950/95 px-2 py-1 font-mono-tech text-xs font-bold text-amber-200">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-zinc-950">$</span>
            <span key={`c-${credits}`} className="animate-balance-pop inline-block">
              {credits.toLocaleString()}
            </span>
            {onOpenCurrency && (
              <button
                onClick={onOpenCurrency}
                title="Wallet & Daily Rewards"
                className="btn-feedback flex h-4 w-4 items-center justify-center rounded bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
              >
                <Plus className="h-3 w-3 stroke-[3]" />
              </button>
            )}
          </div>
          <div className="hidden items-center gap-1.5 rounded-lg border border-sky-400/35 bg-zinc-950/95 px-2 py-1 font-mono-tech text-xs font-bold text-sky-200 sm:flex">
            <Diamond className="h-3.5 w-3.5 text-sky-400" />
            <span key={`d-${diamonds}`} className="animate-balance-pop inline-block">
              {diamonds.toLocaleString()}
            </span>
            {onOpenCurrency && (
              <button
                onClick={onOpenCurrency}
                title="Wallet & Diamonds"
                className="flex h-4 w-4 items-center justify-center rounded bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
              >
                <Plus className="h-3 w-3 stroke-[3]" />
              </button>
            )}
          </div>
          <button
            onClick={onOpenLeaderboard}
            title="Leaderboard"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/95 text-amber-400 hover:border-amber-400/50"
          >
            <Trophy className="h-4 w-4" />
          </button>
          <button
            onClick={onOpenSettings}
            title="Settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/95 text-zinc-200 hover:border-amber-400/50"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            onClick={onHome}
            title="Back to Main Menu"
            className="flex h-8 items-center gap-1 rounded-lg border border-amber-400/50 bg-zinc-950/95 px-2.5 font-display text-[11px] font-bold text-amber-300 hover:bg-zinc-900"
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">HOME</span>
          </button>
        </div>
      </div>

      {/* MOBILE / SMALL-TABLET TOP TAB BAR (keeps 3D stage & bottom carousel uncluttered on phones) */}
      <div className="pointer-events-auto relative z-20 flex shrink-0 items-center gap-1 overflow-x-auto pb-0.5 md:hidden">
        {navButtons.map((btn) => {
          const Icon = btn.icon;
          const active = section === btn.id && !showWheels && !showHistory;
          return (
            <button
              key={btn.id}
              onClick={() => {
                setSection(btn.id);
                setShowWheels(false);
                setShowHistory(false);
                setMobileStatsOpen(true);
              }}
              className={`flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 font-display text-[10px] font-black tracking-wide transition ${
                active
                  ? 'border-yellow-200 bg-amber-400 text-zinc-950'
                  : 'border-white/20 bg-zinc-950/95 text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{btn.shortLabel}</span>
            </button>
          );
        })}
        <button
          onClick={() => {
            setShowWheels((v) => !v);
            setShowHistory(false);
            setMobileStatsOpen(true);
          }}
          className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold ${
            showWheels ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-white/15 bg-zinc-950/95 text-zinc-300'
          }`}
        >
          <Cog className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setMobileStatsOpen((v) => !v)}
          className="ml-auto flex shrink-0 items-center gap-1 rounded-lg border border-white/20 bg-zinc-950/95 px-2 py-1.5 text-[10px] font-bold text-amber-300"
        >
          {mobileStatsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>SPECS</span>
        </button>
      </div>

      {/* Transient toast notifications */}
      {(notice || carError || loadProgress !== null) && (
        <div className="pointer-events-none relative z-20 mx-auto flex shrink-0 flex-col items-center gap-1">
          {loadProgress !== null && (
            <div className="w-56 rounded-lg border border-amber-400/40 bg-zinc-950/95 px-3 py-1.5 text-[10px]">
              <div className="flex justify-between text-zinc-300">
                <span>Loading 3D GLB...</span>
                <span className="font-mono-tech text-amber-300">{Math.round(loadProgress)}%</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full bg-amber-400" style={{ width: `${Math.min(100, loadProgress)}%` }} />
              </div>
            </div>
          )}
          {notice && (
            <div
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-xl ${
                notice.kind === 'ok'
                  ? 'border-emerald-400/50 bg-emerald-950/95 text-emerald-200'
                  : 'border-red-400/50 bg-red-950/95 text-red-200'
              }`}
            >
              {notice.text}
            </div>
          )}
          {carError && (
            <div className="rounded-lg border border-red-400/50 bg-red-950/95 px-3 py-1.5 text-xs text-red-200">
              {carError}
            </div>
          )}
        </div>
      )}

      {/* MIDDLE ROW: Desktop Left Sidebar | Open 3D Car | Right Stats / Upgrade / Customize Card */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-end gap-2 md:justify-between">
        {/* Desktop / Wide-Tablet Left Navigation */}
        <div className="pointer-events-auto hidden w-44 shrink-0 flex-col gap-1.5 md:flex lg:w-52 [@media(max-height:520px)]:gap-1">
          {navButtons.map((btn) => {
            const Icon = btn.icon;
            const active = section === btn.id && !showWheels && !showHistory;
            return (
              <button
                key={btn.id}
                onClick={() => {
                  setSection(btn.id);
                  setShowWheels(false);
                  setShowHistory(false);
                }}
                className={`flex items-center gap-2.5 rounded-lg border-2 px-3 py-2.5 text-left font-display text-[11px] font-black italic tracking-wider shadow-xl transition lg:text-xs [@media(max-height:520px)]:py-1.5 ${
                  active
                    ? 'border-yellow-100 bg-gradient-to-r from-yellow-400 via-amber-400 to-yellow-300 text-zinc-950'
                    : 'border-white/25 bg-zinc-950/92 text-white hover:border-amber-300/70'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:w-3.5" />
                <span className="truncate">{btn.label}</span>
              </button>
            );
          })}

          <div className="mt-0.5 flex gap-1.5">
            <button
              onClick={() => {
                setShowWheels((v) => !v);
                setShowHistory(false);
              }}
              className={`flex flex-1 items-center justify-center gap-1 rounded-md border py-1.5 text-[10px] font-bold transition ${
                showWheels
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-zinc-950/92 text-zinc-300 hover:border-white/35'
              }`}
            >
              <Cog className="h-3 w-3" />
              Wheels
            </button>
            <button
              onClick={() => {
                setShowHistory((v) => !v);
                setShowWheels(false);
              }}
              className={`flex flex-1 items-center justify-center gap-1 rounded-md border py-1.5 text-[10px] font-bold transition ${
                showHistory
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-zinc-950/92 text-zinc-300 hover:border-white/35'
              }`}
            >
              <History className="h-3 w-3" />
              Log
            </button>
          </div>
        </div>

        {/* Right Floating Panel: Vehicle Stats OR Upgrades OR Customization OR Paint OR Wheels OR History */}
        <div
          className={`pointer-events-auto track-scroll flex max-h-full w-60 flex-col gap-2 overflow-y-auto sm:w-68 md:w-72 ${
            mobileStatsOpen ? 'flex' : 'hidden md:flex'
          }`}
        >
          {(section === 'garage' || section === 'dealership') && !showWheels && !showHistory && !currentCar && (
            <div className="rounded-xl border border-amber-400/35 bg-zinc-950/95 p-4 text-center shadow-2xl">
              <CarFront className="mx-auto h-7 w-7 text-amber-400" />
              <div className="mt-2 font-display text-sm font-black italic text-white">NO VEHICLES YET</div>
              <p className="mt-1 text-[11px] text-zinc-400">
                Upload and publish GLB/GLTF vehicles from the Admin Control Center to populate the Garage and Dealership.
              </p>
            </div>
          )}

          {(section === 'garage' || section === 'dealership') && !showWheels && !showHistory && currentCar && (
            <>
              <div className="overflow-hidden rounded-2xl border-2 border-white/30 bg-zinc-950/95 shadow-2xl">
                {/* Header: Car Name + Gold Shield Crest */}
                <div className="flex items-start justify-between gap-2 px-3.5 pt-2.5 pb-1.5 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:pt-2 [@media(max-height:520px)]:pb-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {currentCar.vehicleNumber && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold text-amber-300">
                          #{String(currentCar.vehicleNumber).padStart(3, '0')}
                        </span>
                      )}
                      <span className="truncate font-display text-sm font-black italic leading-tight text-white sm:text-base [@media(max-height:520px)]:text-xs">
                        {currentCar.name}
                      </span>
                    </div>
                    <div className="text-[10px] font-medium text-zinc-300">{currentCar.category}</div>
                  </div>
                  <div className="relative flex h-9 w-8 shrink-0 items-center justify-center [@media(max-height:520px)]:h-7 [@media(max-height:520px)]:w-7">
                    <Shield className="h-full w-full fill-zinc-900 text-amber-400" strokeWidth={1.8} />
                    <span className="absolute font-display text-xs font-black text-amber-300">
                      {ratingGrade}
                    </span>
                  </div>
                </div>

                {/* Full-width Rarity Strip + Gold Stars */}
                <div
                  className={`flex items-center justify-between gap-2 px-3.5 py-1 [@media(max-height:520px)]:px-2.5 ${
                    RARITY_BAR_STYLE[rarity] || RARITY_BAR_STYLE.RARE
                  }`}
                >
                  <span className="font-display text-[10px] font-black italic tracking-[0.12em]">
                    {rarity}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`h-3 w-3 ${
                          s <= stars ? 'fill-amber-300 text-amber-200' : 'text-black/45'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Icon-labeled Spec Bars */}
                <div className="space-y-1.5 px-3.5 py-2 [@media(max-height:520px)]:space-y-1 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:py-1.5">
                  <StatRow
                    icon={<Gauge className="h-2.5 w-2.5" />}
                    label="Top Speed"
                    valueText={`${topSpeedKmh} km/h`}
                    pct={(topSpeedKmh / 440) * 100}
                  />
                  <StatRow
                    icon={<Timer className="h-2.5 w-2.5" />}
                    label="Acceleration"
                    valueText={`${accelSec} s`}
                    pct={((6 - Number(accelSec)) / 4.2) * 100}
                  />
                  <StatRow
                    icon={<Crosshair className="h-2.5 w-2.5" />}
                    label="Handling"
                    valueText={`${handlingPct}%`}
                    pct={handlingPct}
                  />
                  <StatRow
                    icon={<Disc className="h-2.5 w-2.5" />}
                    label="Braking"
                    valueText={`${brakingPct}%`}
                    pct={brakingPct}
                  />
                </div>

                {/* Car Rating Footer with Gold Grade Emblem */}
                <div className="flex items-center justify-between border-t border-white/15 bg-black/40 px-3.5 py-1.5 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:py-1">
                  <span className="font-display text-xs font-bold italic text-zinc-200">Car Rating</span>
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-amber-300 bg-zinc-900 font-display text-xs font-black text-amber-300">
                      {ratingGrade}
                    </span>
                    <span className="font-mono-tech text-base font-black text-white">{overallRating}</span>
                  </div>
                </div>
              </div>

              {/* Action Button: Restricted OR Select/Equipped OR Buy Car */}
              {isRestricted && !isOwned ? (
                <div className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-zinc-500/60 bg-zinc-900/95 py-2 font-display text-xs font-black tracking-wider text-zinc-300">
                  <Lock className="h-4 w-4" />
                  RESTRICTED VEHICLE
                </div>
              ) : isOwned ? (
                <button
                  onClick={() => onSelectCar(currentCar)}
                  disabled={loadingCar}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-yellow-100 bg-gradient-to-b from-yellow-300 via-amber-400 to-amber-500 py-2 font-display text-xs font-black tracking-wider text-zinc-950 shadow-lg hover:bg-amber-300 [@media(max-height:520px)]:py-1.5"
                >
                  <Check className="h-4 w-4 stroke-[3]" />
                  {activeCar?.id === currentCar.id ? 'EQUIPPED IN GARAGE' : 'SELECT VEHICLE'}
                </button>
              ) : (
                <button
                  onClick={() => setConfirmCar(currentCar)}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl border-2 border-lime-200 bg-gradient-to-b from-emerald-500 via-green-600 to-green-700 py-2 shadow-lg hover:bg-emerald-500 [@media(max-height:520px)]:py-1.5"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-yellow-100 bg-amber-400 text-xs font-black text-zinc-950">
                    $
                  </span>
                  <span className="flex flex-col items-start leading-none">
                    <span className="font-mono-tech text-sm font-black text-white">
                      {carPrice.toLocaleString()}
                    </span>
                    <span className="mt-0.5 font-display text-[10px] font-black tracking-[0.14em] text-lime-50">
                      BUY CAR
                    </span>
                  </span>
                </button>
              )}

              {damagePct > 1 && isOwned && (
                <button
                  onClick={onRepairCar}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-950/90 py-1.5 text-[11px] font-bold text-emerald-300"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  Repair ({Math.round(damagePct)}%)
                </button>
              )}
            </>
          )}

          {section === 'upgrade' && !showWheels && !showHistory && (
            <div className="space-y-2 rounded-xl border border-amber-400/35 bg-zinc-950/95 p-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <div>
                  <span className="font-display text-xs font-black italic text-amber-300">
                    PERFORMANCE UPGRADES
                  </span>
                  {currentCar && (
                    <div className="text-[9px] text-zinc-400">
                      Car #{String(currentCar.vehicleNumber ?? currentCar.upgradeConfig?.uploadPosition ?? 1).padStart(3, '0')} · Max {maxAllowedSpeedKmh} km/h
                    </div>
                  )}
                </div>
                <span className="font-mono-tech text-[10px] text-zinc-300">
                  {credits.toLocaleString()}
                </span>
              </div>
              {upgradeList.map((u) => {
                const lv = Math.max(1, upgrades[u.key] ?? 1);
                const maxLv = resolveCarMaxLevel(currentCar, u.key, upgradePolicy);
                const maxed = lv >= maxLv;
                const cost = currentCar
                  ? computeUpgradeStepCost(lv, u.key, currentCar, upgradePolicy)
                  : UPGRADE_PRICES[u.key];
                const gain = computeExpectedUpgradeGain(u.key, currentCar, upgradePolicy);
                const affordable = credits >= cost;
                const fillPct = maxLv > 0 ? Math.min(100, Math.round((lv / maxLv) * 100)) : 100;
                const busy = upgradingPart === u.key;
                return (
                  <div key={u.key} className="rounded-lg border border-white/10 bg-zinc-900 p-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-white">{u.title}</span>
                      <span className="font-mono-tech text-amber-300">
                        Lv {lv}/{maxLv}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[9px] text-emerald-300">
                      <span>{maxed ? 'Fully upgraded' : gain.label}</span>
                      {!maxed && (
                        <span className="font-mono-tech text-zinc-400">{cost.toLocaleString()}</span>
                      )}
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          maxed ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                    <button
                      disabled={maxed || !affordable || busy || !currentCar || !isOwned}
                      onClick={() => {
                        if (busy) return;
                        setUpgradingPart(u.key);
                        Promise.resolve(onUpgradePart(u.key, cost))
                          .then((ok) => {
                            flash(
                              ok ? 'ok' : 'err',
                              ok
                                ? `${u.title} upgraded to Lv ${lv + 1}!`
                                : maxed
                                  ? `${u.title} is already MAX LEVEL`
                                  : 'Insufficient Coins'
                            );
                          })
                          .finally(() => setUpgradingPart(null));
                      }}
                      className="mt-1.5 w-full rounded bg-amber-500 py-1 font-display text-[10px] font-black text-zinc-950 disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                      {maxed
                        ? 'MAX LEVEL'
                        : busy
                          ? 'UPGRADING...'
                          : !isOwned
                            ? 'OWN CAR FIRST'
                            : `UPGRADE · ${cost.toLocaleString()}`}
                    </button>
                  </div>
                );
              })}
              <button
                disabled={credits < FULL_PERFORMANCE_PACKAGE_COST || !isOwned}
                onClick={() => {
                  const ok = onBuyFullPackage();
                  flash(ok ? 'ok' : 'err', ok ? 'Full Performance Package installed!' : 'Insufficient Coins');
                }}
                className="w-full rounded-lg border border-emerald-300 bg-emerald-600 py-2 font-display text-[10px] font-black tracking-wider text-white disabled:opacity-45"
              >
                FULL PACKAGE (+1 ALL) · {FULL_PERFORMANCE_PACKAGE_COST.toLocaleString()}
              </button>
            </div>
          )}

          {section === 'paint' && !showWheels && !showHistory && (
            <div className="space-y-3 rounded-xl border border-amber-400/35 bg-zinc-950/95 p-3 shadow-2xl">
              <div className="font-display text-xs font-black italic text-amber-300">PAINT & FINISH</div>
              <div className="grid grid-cols-4 gap-1.5">
                {CAR_PAINT_OPTIONS.map((opt) => (
                  <button
                    key={opt.hex}
                    onClick={() => {
                      onChangeCustomization({ ...customization, paintHex: opt.hex }, CUSTOMIZATION_PRICES.paintStandard, `Paint: ${opt.name}`);
                      flash('ok', `Applied ${opt.name}`);
                    }}
                    title={opt.name}
                    className={`flex h-9 items-center justify-center rounded-md border ${
                      customization.paintHex === opt.hex ? 'border-amber-300 ring-1 ring-amber-300' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: opt.hex }}
                  >
                    {customization.paintHex === opt.hex && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                ))}
              </div>
              <div>
                <div className="mb-1.5 text-[10px] font-semibold text-zinc-400">Finish Tier</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['standard', 'Standard', CUSTOMIZATION_PRICES.paintStandard],
                      ['metallic', 'Metallic', CUSTOMIZATION_PRICES.paintMetallic],
                      ['matte', 'Matte', CUSTOMIZATION_PRICES.paintPremium],
                      ['gloss', 'Gloss', CUSTOMIZATION_PRICES.paintPremium],
                      ['premium', 'Premium', CUSTOMIZATION_PRICES.paintPremium],
                    ] as Array<[PaintFinish, string, number]>
                  ).map(([id, label, price]) => (
                    <button
                      key={id}
                      onClick={() => {
                        const ok = onChangeCustomization({ ...customization, paintFinish: id }, price, `Finish: ${label}`);
                        flash(ok ? 'ok' : 'err', ok ? `${label} finish applied!` : 'Insufficient Coins');
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-[10px] font-bold ${
                        customization.paintFinish === id
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-white/15 bg-zinc-900 text-zinc-300'
                      }`}
                    >
                      {label} · {price}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'customize' && !showWheels && !showHistory && (
            <div className="space-y-2.5 rounded-xl border border-amber-400/35 bg-zinc-950/95 p-3 shadow-2xl">
              <div className="font-display text-xs font-black italic text-amber-300">VISUAL CUSTOMIZATION</div>
              <div>
                <div className="mb-1 text-[10px] text-zinc-400">Spoiler · {CUSTOMIZATION_PRICES.spoiler.toLocaleString()}</div>
                <div className="grid grid-cols-3 gap-1">
                  {([['none', 'Stock'], ['gt_wing', 'GT Wing'], ['ducktail', 'Ducktail']] as Array<[SpoilerStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => {
                        const cost = id === 'none' ? 0 : CUSTOMIZATION_PRICES.spoiler;
                        const ok = onChangeCustomization({ ...customization, spoiler: id }, cost, `Spoiler: ${label}`);
                        flash(ok ? 'ok' : 'err', ok ? `${label} equipped` : 'Insufficient Coins');
                      }}
                      className={`rounded border py-1.5 text-[10px] font-bold ${
                        customization.spoiler === id ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] text-zinc-400">Body Kit · {CUSTOMIZATION_PRICES.bodyKit.toLocaleString()}</div>
                <div className="grid grid-cols-3 gap-1">
                  {([['stock', 'Stock'], ['street', 'Street'], ['widebody', 'Widebody']] as Array<[BodyKitStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => {
                        const cost = id === 'stock' ? 0 : CUSTOMIZATION_PRICES.bodyKit;
                        const ok = onChangeCustomization({ ...customization, bodyKit: id }, cost, `Body Kit: ${label}`);
                        flash(ok ? 'ok' : 'err', ok ? `${label} kit applied` : 'Insufficient Coins');
                      }}
                      className={`rounded border py-1.5 text-[10px] font-bold ${
                        customization.bodyKit === id ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] text-zinc-400">Decals · {CUSTOMIZATION_PRICES.decal.toLocaleString()}</div>
                <div className="grid grid-cols-2 gap-1">
                  {([['none', 'None'], ['racing_stripes', 'Stripes'], ['side_graphics', 'Gold Line'], ['pro_livery', 'Red Pro']] as Array<[CarDecalStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => {
                        const cost = id === 'none' ? 0 : CUSTOMIZATION_PRICES.decal;
                        const ok = onChangeCustomization({ ...customization, decal: id }, cost, `Decal: ${label}`);
                        flash(ok ? 'ok' : 'err', ok ? `${label} applied` : 'Insufficient Coins');
                      }}
                      className={`rounded border py-1.5 text-[10px] font-bold ${
                        customization.decal === id ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] text-zinc-400">Wheels · {CUSTOMIZATION_PRICES.wheels.toLocaleString()}</div>
                <div className="mb-1 grid grid-cols-3 gap-1">
                  {([['stock', 'Stock'], ['sport', 'Sport'], ['deep_dish', 'Deep']] as Array<[WheelStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => {
                        const ok = onChangeCustomization({ ...customization, wheelStyle: id }, id === 'stock' ? 0 : CUSTOMIZATION_PRICES.wheels, `Wheels: ${label}`);
                        flash(ok ? 'ok' : 'err', ok ? `${label} wheels fitted` : 'Insufficient Coins');
                      }}
                      className={`rounded border py-1 text-[10px] font-bold ${
                        customization.wheelStyle === id ? 'border-amber-400 bg-amber-500/25 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {RIM_COLORS.map((r) => (
                    <button
                      key={r.hex}
                      title={r.name}
                      onClick={() => onChangeCustomization({ ...customization, rimColor: r.hex }, 0)}
                      className={`h-6 rounded border ${customization.rimColor === r.hex ? 'border-amber-300 ring-1 ring-amber-300' : 'border-white/20'}`}
                      style={{ backgroundColor: r.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] text-zinc-400">Neon Underglow · {CUSTOMIZATION_PRICES.neon.toLocaleString()}</div>
                <div className="grid grid-cols-6 gap-1">
                  {NEON_COLORS.map((n) => (
                    <button
                      key={n.name}
                      title={n.name}
                      onClick={() => {
                        const nextNeon = n.hex || null;
                        const ok = onChangeCustomization({ ...customization, neonColor: nextNeon }, nextNeon ? CUSTOMIZATION_PRICES.neon : 0, `Neon: ${n.name}`);
                        flash(ok ? 'ok' : 'err', ok ? `${n.name} neon updated` : 'Insufficient Coins');
                      }}
                      className={`h-6 rounded border text-[9px] font-bold ${
                        (customization.neonColor || '') === n.hex ? 'border-amber-300 ring-1 ring-amber-300' : 'border-white/20'
                      }`}
                      style={{ backgroundColor: n.hex || '#18181b' }}
                    >
                      {!n.hex ? '×' : ''}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] text-zinc-400">Number Plate · {CUSTOMIZATION_PRICES.plate}</div>
                <div className="flex gap-1.5">
                  <input
                    value={plateDraft}
                    maxLength={10}
                    onChange={(e) => setPlateDraft(e.target.value.toUpperCase())}
                    className="min-w-0 flex-1 rounded border border-white/15 bg-zinc-900 px-2 py-1 font-mono-tech text-[11px] text-white"
                  />
                  <button
                    onClick={() => {
                      const ok = onChangeCustomization({ ...customization, plateText: plateDraft }, CUSTOMIZATION_PRICES.plate, `Plate: ${plateDraft}`);
                      flash(ok ? 'ok' : 'err', ok ? 'Plate updated!' : 'Insufficient Coins');
                    }}
                    className="rounded bg-amber-500 px-2.5 text-[10px] font-black text-zinc-950"
                  >
                    SET
                  </button>
                </div>
              </div>
            </div>
          )}

          {showWheels && (
            <div className="space-y-2 rounded-xl border border-amber-400/35 bg-zinc-950/95 p-3 shadow-2xl">
              <div className="font-display text-xs font-black italic text-amber-300">WHEEL RIG MAPPING</div>
              {([['fl', 'Front Left'], ['fr', 'Front Right'], ['rl', 'Rear Left'], ['rr', 'Rear Right']] as Array<[keyof WheelMapping, string]>).map(([k, lbl]) => (
                <div key={k}>
                  <label className="text-[10px] text-zinc-400">{lbl}</label>
                  <select
                    value={wheelMapping[k] || ''}
                    onChange={(e) => onApplyWheelMapping({ ...wheelMapping, [k]: e.target.value })}
                    className="mt-0.5 w-full rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="">Auto</option>
                    {availableNodes.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {showHistory && (
            <div className="space-y-1.5 rounded-xl border border-amber-400/35 bg-zinc-950/95 p-3 shadow-2xl">
              <div className="font-display text-xs font-black italic text-amber-300">PURCHASE HISTORY</div>
              {purchaseHistory.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-zinc-400">No purchases yet.</div>
              ) : (
                purchaseHistory.slice(0, 12).map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded border border-white/10 bg-zinc-900 px-2 py-1.5 text-[10px]">
                    <span className="truncate text-zinc-200">{p.label}</span>
                    <span className="shrink-0 font-mono-tech text-amber-300">-{p.cost.toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM SECTION: Category Filter + Camera View Controls + Unclipped Horizontal Vehicle Carousel */}
      <div className="relative z-20 flex shrink-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {section === 'dealership' ? (
            <div className="pointer-events-auto flex max-w-full gap-1 overflow-x-auto pb-0.5">
              {CAR_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`shrink-0 rounded-md border px-2 py-1 text-[10px] font-bold ${
                    categoryFilter === cat
                      ? 'border-amber-300 bg-amber-500 text-zinc-950'
                      : 'border-white/15 bg-zinc-950/95 text-zinc-300'
                  }`}
                >
                  {cat.replace(' Cars', '')}
                </button>
              ))}
            </div>
          ) : (
            <div className="hidden text-[10px] font-semibold tracking-wider text-zinc-300 sm:block">
              GARAGE FLEET ({visibleCars.length})
            </div>
          )}

          {/* Camera Presets & Zoom Bar */}
          <div className="pointer-events-auto ml-auto flex items-center gap-0.5 rounded-lg border border-white/15 bg-zinc-950/95 px-1.5 py-1 text-[10px] sm:gap-1">
            <button onClick={() => onRotateGarage(-0.5)} title="Rotate Left" className="rounded p-1 text-zinc-300 hover:text-amber-300">
              <RotateCcw className="h-3 w-3" />
            </button>
            <button onClick={() => onRotateGarage(0.5)} title="Rotate Right" className="rounded p-1 text-zinc-300 hover:text-amber-300">
              <RotateCw className="h-3 w-3" />
            </button>
            {(['hero', 'front', 'side', 'rear', 'orbit'] as const).map((preset) => (
              <button
                key={preset}
                onClick={() => onSetCameraPreset(preset)}
                className="rounded px-1.5 py-0.5 font-display font-bold uppercase text-zinc-300 hover:bg-zinc-800 hover:text-amber-300"
              >
                {preset}
              </button>
            ))}
            <button onClick={() => onZoomGarage(-0.14)} title="Zoom In" className="rounded p-1 text-zinc-300 hover:text-amber-300">
              <ZoomIn className="h-3 w-3" />
            </button>
            <button onClick={() => onZoomGarage(0.14)} title="Zoom Out" className="rounded p-1 text-zinc-300 hover:text-amber-300">
              <ZoomOut className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Bottom Horizontal Vehicle Carousel — Full height, zero clipping, responsive buttons */}
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-zinc-950/92 p-1.5 shadow-2xl">
          <button
            type="button"
            onClick={() => scrollCarousel(-1)}
            aria-label="Scroll cars left"
            className="flex h-[108px] w-9 shrink-0 items-center justify-center rounded-lg border border-white/25 bg-zinc-900 text-white shadow hover:border-amber-300 hover:text-amber-300 sm:h-[120px] sm:w-10 [@media(max-height:520px)]:h-[88px]"
          >
            <ChevronLeft className="h-5 w-5 stroke-[2.5]" />
          </button>

          <div
            ref={carouselRef}
            className="flex min-w-0 flex-1 items-stretch gap-2.5 overflow-x-auto overflow-y-hidden px-1 py-1 scroll-smooth"
          >
            {visibleCars.length === 0 ? (
              <div className="flex h-[108px] flex-1 items-center justify-center text-xs text-zinc-400 sm:h-[120px]">
                No vehicles match this category.
              </div>
            ) : (
              visibleCars.map((car) => {
                const selected = currentCar?.id === car.id;
                const owned = isCarOwned(car, ownedCarIds, resolvedStarterId);
                const isStarter = Boolean(resolvedStarterId && car.id === resolvedStarterId);
                const restricted = car.ownershipMode === 'restricted' && !owned;
                const displayPrice = isStarter ? 0 : Math.max(0, car.price ?? 0);
                return (
                  <button
                    key={car.id}
                    ref={(el) => {
                      cardRefs.current[car.id] = el;
                    }}
                    type="button"
                    onClick={() => onSelectCar(car)}
                    className={`relative flex h-[108px] w-40 shrink-0 flex-col justify-between overflow-hidden rounded-xl border-2 bg-zinc-900 text-left transition sm:h-[120px] sm:w-44 [@media(max-height:520px)]:h-[88px] [@media(max-height:520px)]:w-36 ${
                      selected
                        ? 'border-amber-300 ring-2 ring-yellow-300/65'
                        : 'border-white/25 hover:border-amber-200/75'
                    }`}
                  >
                    <div className="flex min-h-0 flex-1 flex-col justify-between px-2.5 pt-1.5 pb-1">
                      <div className="flex min-w-0 items-center justify-between gap-1">
                        <span className="flex min-w-0 items-center gap-1 font-display text-[10px] leading-tight font-bold tracking-wide text-white">
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full border border-white/40"
                            style={{ backgroundColor: car.defaultColor || '#e11d2a' }}
                          />
                          <span className="truncate">
                            {car.vehicleNumber ? `#${String(car.vehicleNumber).padStart(3, '0')} ` : ''}
                            {car.name}
                          </span>
                        </span>
                        <span className={`shrink-0 font-display text-[8px] font-black ${RARITY_CHIP_TEXT[car.rarity || 'RARE'] || 'text-amber-300'}`}>
                          {car.rarity || 'RARE'}
                        </span>
                      </div>
                      <div className="min-h-0 flex-1 px-1 py-0.5">
                        <CarThumbnailSvg color={car.defaultColor || '#e11d2a'} />
                      </div>
                    </div>

                    {/* Full-width Bottom Status Strip */}
                    <div className="w-full shrink-0 border-t border-white/10">
                      {owned ? (
                        <div className="flex w-full items-center justify-center gap-1 bg-amber-400 py-1 font-display text-[10px] font-black tracking-wider text-zinc-950">
                          <Check className="h-3 w-3 stroke-[3.5]" />
                          {isStarter ? 'STARTER · OWNED' : 'OWNED'}
                        </div>
                      ) : restricted ? (
                        <div className="flex w-full items-center justify-center gap-1 bg-zinc-800 py-1 font-mono-tech text-[10px] font-bold text-zinc-300">
                          <Lock className="h-2.5 w-2.5" /> RESTRICTED
                        </div>
                      ) : (
                        <div className="flex w-full items-center justify-center gap-1.5 bg-zinc-950 py-1 font-mono-tech text-[10px] font-bold text-white">
                          <Lock className="h-2.5 w-2.5 text-amber-400" />
                          <span>{displayPrice.toLocaleString()}</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => scrollCarousel(1)}
            aria-label="Scroll cars right"
            className="flex h-[108px] w-9 shrink-0 items-center justify-center rounded-lg border border-white/25 bg-zinc-900 text-white shadow hover:border-amber-300 hover:text-amber-300 sm:h-[120px] sm:w-10 [@media(max-height:520px)]:h-[88px]"
          >
            <ChevronRight className="h-5 w-5 stroke-[2.5]" />
          </button>
        </div>

        {/* Dedicated non-overlapping ad space below carousel (renders null when inactive) */}
        {(section === 'garage' || section === 'dealership') && (
          <AdSlot
            placement={section === 'dealership' ? 'dealership_native' : 'garage_native'}
            compact
            className="mt-1.5"
          />
        )}
      </div>

      {/* Purchase Confirmation Modal */}
      {confirmCar && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-amber-400/50 bg-zinc-950 p-5 text-center shadow-2xl">
            <div className="font-display text-lg font-black italic text-white">{confirmCar.name}</div>
            <div className="mt-0.5 text-xs text-zinc-400">{confirmCar.category} · {confirmCar.rarity || 'RARE'}</div>
            <div className="mt-4 rounded-xl border border-white/10 bg-zinc-900 p-3 font-mono-tech text-sm">
              <div className="flex justify-between text-zinc-400">
                <span>Price</span>
                <span className="font-bold text-amber-300">{(confirmCar.price ?? 0).toLocaleString()} Coins</span>
              </div>
              <div className="mt-1 flex justify-between text-zinc-400">
                <span>Your Balance</span>
                <span className={`font-bold ${credits >= (confirmCar.price ?? 0) ? 'text-emerald-400' : 'text-red-400'}`}>
                  {credits.toLocaleString()} Coins
                </span>
              </div>
            </div>
            {credits < (confirmCar.price ?? 0) && (
              <div className="mt-3 flex items-center justify-center gap-1.5 text-xs font-semibold text-red-400">
                <AlertTriangle className="h-4 w-4" />
                Insufficient Coins
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setConfirmCar(null)}
                className="flex-1 rounded-lg border border-white/15 bg-zinc-900 py-2 font-display text-xs font-bold text-zinc-300"
              >
                CANCEL
              </button>
              <button
                disabled={credits < (confirmCar.price ?? 0)}
                onClick={handleConfirmPurchase}
                className="flex-1 rounded-lg bg-emerald-500 py-2 font-display text-xs font-black text-zinc-950 disabled:bg-zinc-800 disabled:text-zinc-500"
              >
                CONFIRM BUY
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
