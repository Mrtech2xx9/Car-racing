import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CarFront,
  Check,
  ChevronLeft,
  ChevronRight,
  Cog,
  Diamond,
  History,
  Home,
  Lock,
  Palette,
  Paintbrush,
  RotateCcw,
  RotateCw,
  Settings,
  ShoppingCart,
  Star,
  Trophy,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PurchaseRecord } from '../game/playerProfile';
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

export type GarageSection = 'garage' | 'dealership' | 'upgrade' | 'customize' | 'paint';

interface PlayerGaragePanelProps {
  initialSection?: GarageSection;
  cars: CarModelSpec[];
  ownedCarIds: string[];
  activeCar: CarModelSpec | null;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  credits: number;
  diamonds: number;
  playerName: string;
  playerLevel: number;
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
  onUpgradePart: (part: keyof CarUpgrades, cost: number) => boolean;
  onBuyFullPackage: () => boolean;
  onRepairCar: () => void;
  onApplyWheelMapping: (mapping: WheelMapping) => void;
  onHome: () => void;
  onOpenSettings: () => void;
  onOpenLeaderboard: () => void;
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

const RARITY_STYLE: Record<string, string> = {
  COMMON: 'bg-zinc-600/80 text-zinc-100',
  UNCOMMON: 'bg-emerald-600/85 text-white',
  RARE: 'bg-blue-600/85 text-white',
  EPIC: 'bg-purple-600/90 text-white',
  LEGENDARY: 'bg-gradient-to-r from-purple-600 via-fuchsia-600 to-amber-500 text-white',
};

function StatRow({ label, valueText, pct }: { label: string; valueText: string; pct: number }) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between text-[10px]">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono-tech font-bold text-white">{valueText}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div
          className="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all"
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
  activeCar,
  customization,
  upgrades,
  credits,
  diamonds,
  playerName,
  playerLevel,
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
}: PlayerGaragePanelProps) {
  const [section, setSection] = useState<GarageSection>(initialSection);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [confirmCar, setConfirmCar] = useState<CarModelSpec | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showWheels, setShowWheels] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [plateDraft, setPlateDraft] = useState(customization.plateText || 'DRAVYRON');
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const dragXRef = useRef<number | null>(null);

  const visibleCars = useMemo(() => {
    let list = cars;
    if (section === 'dealership' && categoryFilter !== 'All') {
      list = cars.filter((c) => c.category === categoryFilter);
    }
    return list;
  }, [cars, section, categoryFilter]);

  const currentCar = activeCar || visibleCars[0] || null;
  const isOwned = currentCar ? ownedCarIds.includes(currentCar.id) || Boolean(currentCar.isStarter) : false;
  const carPrice = currentCar?.price ?? 0;
  const rarity = currentCar?.rarity ?? 'RARE';
  const stars = currentCar?.stars ?? 3;

  const boostSpeed = (upgrades.engine - 1) * 10 + (upgrades.turbo - 1) * 9 + (upgrades.ecu - 1) * 7;
  const topSpeedKmh = currentCar
    ? Math.round(170 + (currentCar.topSpeed ?? 7) * 24 + boostSpeed)
    : 0;
  const accelSec = currentCar
    ? Math.max(
        1.7,
        5.8 -
          (currentCar.acceleration ?? 7) * 0.34 -
          (upgrades.turbo - 1) * 0.09 -
          (upgrades.gearbox - 1) * 0.07
      ).toFixed(1)
    : '0.0';
  const handlingPct = currentCar
    ? Math.min(99, Math.round(45 + (currentCar.handling ?? 7) * 4.5 + (upgrades.tires - 1) * 2 + (upgrades.suspension - 1) * 1.5))
    : 0;
  const brakingPct = currentCar
    ? Math.min(99, Math.round(45 + (currentCar.braking ?? currentCar.handling ?? 7) * 4.4 + (upgrades.brakes - 1) * 2.5))
    : 0;
  const overallRating = currentCar
    ? Math.round(
        ((currentCar.topSpeed ?? 7) +
          (currentCar.acceleration ?? 7) +
          (currentCar.handling ?? 7) +
          (currentCar.braking ?? 7)) *
          23 +
          ((upgrades.engine - 1) +
            (upgrades.turbo - 1) +
            (upgrades.brakes - 1) +
            (upgrades.tires - 1) +
            (upgrades.suspension - 1) +
            (upgrades.gearbox - 1) +
            (upgrades.ecu - 1)) *
            6
      )
    : 0;
  const ratingGrade = overallRating >= 900 ? 'S' : overallRating >= 750 ? 'A' : overallRating >= 600 ? 'B' : 'C';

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
    carouselRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' });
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

  const navButtons: Array<{ id: GarageSection; label: string; icon: typeof CarFront }> = [
    { id: 'garage', label: 'GARAGE', icon: CarFront },
    { id: 'dealership', label: 'CAR DEALERSHIP', icon: ShoppingCart },
    { id: 'upgrade', label: 'UPGRADE', icon: Wrench },
    { id: 'customize', label: 'CUSTOMIZE', icon: Palette },
    { id: 'paint', label: 'PAINT JOB', icon: Paintbrush },
  ];

  const upgradeList: Array<{ key: keyof CarUpgrades; title: string; desc: string }> = [
    { key: 'engine', title: 'Engine', desc: 'More horsepower & top speed' },
    { key: 'turbo', title: 'Turbo', desc: 'Stronger boost & mid-range torque' },
    { key: 'brakes', title: 'Brakes', desc: 'Shorter stopping distance' },
    { key: 'tires', title: 'Tires', desc: 'Peak lateral grip & traction' },
    { key: 'suspension', title: 'Suspension', desc: 'Sharper corner stability' },
    { key: 'gearbox', title: 'Gearbox', desc: 'Crisper acceleration response' },
    { key: 'ecu', title: 'ECU Tune', desc: 'Balanced overall performance' },
  ];

  return (
    <div className="safe-hud-insets pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-3.5">
      {/* Interactive invisible 360° drag zone over the live 3D car center */}
      <div
        onPointerDown={handleStageDragStart}
        onPointerMove={handleStageDragMove}
        onPointerUp={handleStageDragEnd}
        onPointerCancel={handleStageDragEnd}
        className="pointer-events-auto fixed inset-x-48 inset-y-16 cursor-grab active:cursor-grabbing"
      />

      {/* Top Showroom Header */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-zinc-950/90 px-2.5 py-1.5 shadow-xl">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/60 bg-gradient-to-br from-red-600 to-zinc-950 font-mono-tech text-xs font-bold text-white">
            {playerLevel}
          </div>
          <div className="hidden sm:block">
            <div className="font-display text-xs font-bold text-white">{playerName}</div>
            <div className="h-1 w-20 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full bg-amber-400" style={{ width: `${xpPct}%` }} />
            </div>
          </div>
        </div>

        <div className="hidden font-display text-xl font-black italic tracking-[0.06em] text-transparent bg-clip-text bg-gradient-to-b from-white via-zinc-200 to-zinc-500 drop-shadow-[0_4px_12px_rgba(0,0,0,0.9)] md:block lg:text-3xl">
          DRAVYRON{' '}
          <span className="text-transparent bg-clip-text bg-gradient-to-b from-red-400 via-red-600 to-red-800">
            RACING
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-zinc-950/90 px-2.5 py-1.5 font-mono-tech text-xs font-bold text-amber-200">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-zinc-950">$</span>
            {credits.toLocaleString()}
          </div>
          <div className="hidden items-center gap-1.5 rounded-lg border border-sky-400/35 bg-zinc-950/90 px-2.5 py-1.5 font-mono-tech text-xs font-bold text-sky-200 sm:flex">
            <Diamond className="h-3.5 w-3.5 text-sky-400" />
            {diamonds.toLocaleString()}
          </div>
          <button
            onClick={onOpenLeaderboard}
            title="Leaderboard"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/90 text-amber-400 hover:border-amber-400/50"
          >
            <Trophy className="h-4 w-4" />
          </button>
          <button
            onClick={onOpenSettings}
            title="Settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/90 text-zinc-200 hover:border-amber-400/50"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            onClick={onHome}
            title="Back to Main Menu"
            className="flex h-8 items-center gap-1 rounded-lg border border-amber-400/50 bg-zinc-950/90 px-2.5 font-display text-[11px] font-bold text-amber-300 hover:bg-zinc-900"
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">HOME</span>
          </button>
        </div>
      </div>

      {/* Transient toast notifications */}
      {(notice || carError || loadProgress !== null) && (
        <div className="pointer-events-none relative z-20 mx-auto mt-1 flex flex-col items-center gap-1">
          {loadProgress !== null && (
            <div className="w-56 rounded-lg border border-amber-400/40 bg-zinc-950/92 px-3 py-1.5 text-[10px]">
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
                  ? 'border-emerald-400/50 bg-emerald-950/92 text-emerald-200'
                  : 'border-red-400/50 bg-red-950/92 text-red-200'
              }`}
            >
              {notice.text}
            </div>
          )}
          {carError && (
            <div className="rounded-lg border border-red-400/50 bg-red-950/92 px-3 py-1.5 text-xs text-red-200">
              {carError}
            </div>
          )}
        </div>
      )}

      {/* Middle Row: Left Showroom Nav | Open 3D Car | Right Stats / Upgrade / Customize Card */}
      <div className="relative z-10 my-auto flex min-h-0 flex-1 items-center justify-between gap-2 py-1.5">
        {/* Left Navigation (matches Garage reference image) */}
        <div className="pointer-events-auto flex w-40 flex-col gap-1.5 sm:w-48">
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
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left font-display text-[11px] font-black italic tracking-wider shadow-lg transition sm:text-xs ${
                  active
                    ? 'border-yellow-200 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-zinc-950 shadow-[0_0_20px_rgba(250,204,21,0.35)]'
                    : 'border-white/15 bg-zinc-950/88 text-zinc-200 hover:border-amber-400/50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{btn.label}</span>
              </button>
            );
          })}

          <div className="mt-1 flex gap-1.5">
            <button
              onClick={() => {
                setShowWheels((v) => !v);
                setShowHistory(false);
              }}
              className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-bold ${
                showWheels
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-zinc-950/88 text-zinc-300'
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
              className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-bold ${
                showHistory
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/15 bg-zinc-950/88 text-zinc-300'
              }`}
            >
              <History className="h-3 w-3" />
              Log
            </button>
          </div>
        </div>

        {/* Right Floating Panel: Vehicle Stats OR Upgrades OR Customization OR Paint OR Wheels OR History */}
        <div className="pointer-events-auto track-scroll flex max-h-full w-60 flex-col gap-2 overflow-y-auto sm:w-72">
          {(section === 'garage' || section === 'dealership') && !showWheels && !showHistory && currentCar && (
            <>
              <div className="rounded-xl border border-amber-400/35 bg-zinc-950/92 p-3.5 shadow-2xl">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-display text-base font-black italic text-white sm:text-lg">
                      {currentCar.name}
                    </div>
                    <div className="text-[10px] text-zinc-400">{currentCar.category}</div>
                  </div>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/60 bg-amber-500/15 font-display text-xs font-black text-amber-300">
                    {ratingGrade}
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <span
                    className={`rounded px-2 py-0.5 font-display text-[10px] font-black tracking-wider ${
                      RARITY_STYLE[rarity] || RARITY_STYLE.RARE
                    }`}
                  >
                    {rarity}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`h-3 w-3 ${
                          s <= stars ? 'fill-amber-400 text-amber-400' : 'text-zinc-700'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="mt-3 space-y-2 border-t border-white/10 pt-2.5">
                  <StatRow label="Top Speed" valueText={`${topSpeedKmh} km/h`} pct={(topSpeedKmh / 440) * 100} />
                  <StatRow label="Acceleration" valueText={`${accelSec} s`} pct={((6 - Number(accelSec)) / 4.2) * 100} />
                  <StatRow label="Handling" valueText={`${handlingPct}%`} pct={handlingPct} />
                  <StatRow label="Braking" valueText={`${brakingPct}%`} pct={brakingPct} />
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5">
                  <span className="text-[11px] font-semibold text-zinc-300">Car Rating</span>
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-amber-400 bg-amber-500/20 font-display text-xs font-black text-amber-300">
                      {ratingGrade}
                    </span>
                    <span className="font-mono-tech text-base font-black text-white">{overallRating}</span>
                  </div>
                </div>
              </div>

              {/* Large Purchase / Equip Action Button (matches Garage reference green button) */}
              {isOwned ? (
                <button
                  onClick={() => onSelectCar(currentCar)}
                  disabled={loadingCar}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-amber-300 bg-gradient-to-b from-amber-400 to-amber-600 py-2.5 font-display text-xs font-black tracking-wider text-zinc-950 shadow-xl hover:brightness-110"
                >
                  <Check className="h-4 w-4 stroke-[3]" />
                  {activeCar?.id === currentCar.id ? 'EQUIPPED IN GARAGE' : 'SELECT VEHICLE'}
                </button>
              ) : (
                <button
                  onClick={() => setConfirmCar(currentCar)}
                  className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-emerald-300 bg-gradient-to-b from-emerald-500 to-emerald-700 py-2 shadow-[0_0_24px_rgba(16,185,129,0.4)] hover:brightness-110"
                >
                  <span className="flex items-center gap-1.5 font-mono-tech text-sm font-black text-white">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-yellow-300 text-[9px] font-black text-zinc-950">$</span>
                    {carPrice.toLocaleString()}
                  </span>
                  <span className="font-display text-[11px] font-black tracking-widest text-emerald-100">
                    BUY CAR
                  </span>
                </button>
              )}

              {damagePct > 1 && isOwned && (
                <button
                  onClick={onRepairCar}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-950/75 py-1.5 text-[11px] font-bold text-emerald-300"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  Repair ({Math.round(damagePct)}%)
                </button>
              )}
            </>
          )}

          {section === 'upgrade' && !showWheels && !showHistory && (
            <div className="space-y-2 rounded-xl border border-amber-400/35 bg-zinc-950/92 p-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <span className="font-display text-xs font-black italic text-amber-300">PERFORMANCE UPGRADES</span>
                <span className="font-mono-tech text-[10px] text-zinc-400">{credits.toLocaleString()} CR</span>
              </div>
              {upgradeList.map((u) => {
                const lv = upgrades[u.key] ?? 1;
                const maxed = lv >= 5;
                const cost = UPGRADE_PRICES[u.key];
                const affordable = credits >= cost;
                return (
                  <div key={u.key} className="rounded-lg border border-white/10 bg-zinc-900/75 p-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-white">{u.title}</span>
                      <span className="font-mono-tech text-amber-300">Lv {lv}/5</span>
                    </div>
                    <div className="mt-1 flex gap-0.5">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <span key={i} className={`h-1 flex-1 rounded-full ${i <= lv ? 'bg-amber-400' : 'bg-zinc-800'}`} />
                      ))}
                    </div>
                    <button
                      disabled={maxed || !affordable}
                      onClick={() => {
                        const ok = onUpgradePart(u.key, cost);
                        flash(ok ? 'ok' : 'err', ok ? `${u.title} upgraded to Lv ${lv + 1}!` : 'Insufficient Coins');
                      }}
                      className="mt-1.5 w-full rounded bg-amber-500 py-1 font-display text-[10px] font-black text-zinc-950 disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                      {maxed ? 'MAX LEVEL' : `UPGRADE · ${cost.toLocaleString()}`}
                    </button>
                  </div>
                );
              })}
              <button
                disabled={credits < FULL_PERFORMANCE_PACKAGE_COST}
                onClick={() => {
                  const ok = onBuyFullPackage();
                  flash(ok ? 'ok' : 'err', ok ? 'Full Performance Package installed!' : 'Insufficient Coins');
                }}
                className="w-full rounded-lg border border-emerald-300 bg-gradient-to-r from-emerald-600 to-emerald-500 py-2 font-display text-[10px] font-black tracking-wider text-white disabled:opacity-45"
              >
                FULL PACKAGE · {FULL_PERFORMANCE_PACKAGE_COST.toLocaleString()}
              </button>
            </div>
          )}

          {section === 'paint' && !showWheels && !showHistory && (
            <div className="space-y-3 rounded-xl border border-amber-400/35 bg-zinc-950/92 p-3 shadow-2xl">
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
                    {customization.paintHex === opt.hex && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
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
            <div className="space-y-2.5 rounded-xl border border-amber-400/35 bg-zinc-950/92 p-3 shadow-2xl">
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
            <div className="space-y-2 rounded-xl border border-amber-400/35 bg-zinc-950/92 p-3 shadow-2xl">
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
            <div className="space-y-1.5 rounded-xl border border-amber-400/35 bg-zinc-950/92 p-3 shadow-2xl">
              <div className="font-display text-xs font-black italic text-amber-300">PURCHASE HISTORY</div>
              {purchaseHistory.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-zinc-400">No purchases yet.</div>
              ) : (
                purchaseHistory.slice(0, 12).map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded border border-white/10 bg-zinc-900/70 px-2 py-1.5 text-[10px]">
                    <span className="truncate text-zinc-200">{p.label}</span>
                    <span className="shrink-0 font-mono-tech text-amber-300">-{p.cost.toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom: Dealership Category Filter + Camera View Controls + Horizontal Vehicle Carousel */}
      <div className="relative z-10 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {section === 'dealership' ? (
            <div className="pointer-events-auto flex gap-1 overflow-x-auto pb-0.5">
              {CAR_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`shrink-0 rounded-md border px-2 py-1 text-[10px] font-bold ${
                    categoryFilter === cat
                      ? 'border-amber-300 bg-amber-500 text-zinc-950'
                      : 'border-white/15 bg-zinc-950/88 text-zinc-300'
                  }`}
                >
                  {cat.replace(' Cars', '')}
                </button>
              ))}
            </div>
          ) : (
            <div />
          )}

          {/* Camera Presets & Zoom Bar */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-950/88 px-1.5 py-1 text-[10px]">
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

        {/* Bottom Horizontal Vehicle Carousel (matches Garage reference image) */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => scrollCarousel(-1)}
            className="flex h-16 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/92 text-zinc-200 hover:border-amber-400"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div ref={carouselRef} className="flex flex-1 gap-2 overflow-x-auto pb-0.5">
            {visibleCars.map((car) => {
              const selected = currentCar?.id === car.id;
              const owned = ownedCarIds.includes(car.id) || Boolean(car.isStarter);
              return (
                <button
                  key={car.id}
                  onClick={() => onSelectCar(car)}
                  className={`flex h-16 w-36 shrink-0 flex-col justify-between rounded-xl border-2 bg-zinc-950/92 p-2 text-left transition sm:w-40 ${
                    selected
                      ? 'border-amber-300 shadow-[0_0_18px_rgba(250,204,21,0.45)]'
                      : 'border-white/15 hover:border-white/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="h-3 w-6 rounded-sm border border-white/25"
                      style={{ backgroundColor: car.defaultColor || '#e11d2a' }}
                    />
                    <span className="truncate font-display text-[9px] font-bold text-zinc-400">
                      {car.rarity || 'RARE'}
                    </span>
                  </div>
                  <div className="truncate font-display text-[11px] font-bold text-white">
                    {car.name}
                  </div>
                  <div className="flex items-center justify-center rounded py-0.5 font-display text-[10px] font-black tracking-wider">
                    {owned ? (
                      <span className="flex w-full items-center justify-center gap-1 rounded bg-amber-400 py-0.5 text-zinc-950">
                        <Check className="h-3 w-3 stroke-[3]" /> OWNED
                      </span>
                    ) : (
                      <span className="flex w-full items-center justify-center gap-1 rounded bg-zinc-800/90 py-0.5 font-mono-tech text-zinc-200">
                        <Lock className="h-2.5 w-2.5" /> {(car.price ?? 0).toLocaleString()}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            onClick={() => scrollCarousel(1)}
            className="flex h-16 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/92 text-zinc-200 hover:border-amber-400"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Purchase Confirmation Modal */}
      {confirmCar && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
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
