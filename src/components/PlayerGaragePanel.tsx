import { useState } from 'react';
import {
  CarFront,
  Check,
  Cog,
  Lock,
  Palette,
  RotateCcw,
  RotateCw,
  Shield,
  Wrench,
} from 'lucide-react';
import {
  BodyKitStyle,
  CAR_PAINT_OPTIONS,
  CarCustomization,
  CarModelSpec,
  CarUpgrades,
  SpoilerStyle,
  WheelMapping,
  WheelStyle,
} from '../game/types';

interface PlayerGaragePanelProps {
  cars: CarModelSpec[];
  activeCar: CarModelSpec | null;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  credits: number;
  damagePct: number;
  availableNodes: string[];
  wheelMapping: WheelMapping;
  loadingCar: boolean;
  loadProgress: number | null;
  carError: string | null;
  onSelectCar: (spec: CarModelSpec) => void;
  isAdmin: boolean;
  allowCustomization: boolean;
  onOpenAdminCars: () => void;
  onRotateGarage: (deltaRad: number) => void;
  onChangeCustomization: (next: CarCustomization) => void;
  onUpgradePart: (part: keyof CarUpgrades, cost: number) => void;
  onRepairCar: () => void;
  onApplyWheelMapping: (mapping: WheelMapping) => void;
}

type GarageTab = 'cars' | 'customize' | 'upgrades' | 'wheels';

const RIM_COLORS = [
  { name: 'Alloy', hex: '#cbd5e1' },
  { name: 'Gold', hex: '#d4af37' },
  { name: 'Bronze', hex: '#b45309' },
  { name: 'Obsidian', hex: '#18181b' },
  { name: 'Crimson', hex: '#dc2626' },
  { name: 'Pearl', hex: '#f4f4f5' },
];

function StatBar({ label, value }: { label: string; value: number }) {
  const pct = Math.max(10, Math.min(100, (value / 10) * 100));
  return (
    <div className="flex items-center gap-2.5 text-xs">
      <span className="w-16 shrink-0 text-zinc-400">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
        <div
          className="h-full bg-gradient-to-r from-amber-600 to-yellow-300 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-5 text-right font-mono-tech text-zinc-200">{value}</span>
    </div>
  );
}

const UPGRADE_COST = (level: number) => 800 * level;

export function PlayerGaragePanel({
  cars,
  activeCar,
  customization,
  upgrades,
  credits,
  damagePct,
  availableNodes,
  wheelMapping,
  loadingCar,
  loadProgress,
  carError,
  onSelectCar,
  isAdmin,
  allowCustomization,
  onOpenAdminCars,
  onRotateGarage,
  onChangeCustomization,
  onUpgradePart,
  onRepairCar,
  onApplyWheelMapping,
}: PlayerGaragePanelProps) {
  const [tab, setTab] = useState<GarageTab>('cars');

  const estSpeedKmh = activeCar
    ? Math.round(180 + (activeCar.topSpeed ?? 7) * 16 + (upgrades.engine - 1) * 12)
    : 0;
  const estPowerHp = activeCar
    ? Math.round((activeCar.powerHp ?? 420 + (activeCar.topSpeed ?? 7) * 32) + (upgrades.engine - 1) * 48)
    : 0;
  const estWeightKg = activeCar ? activeCar.weightKg ?? 1380 : 0;

  return (
    <div className="mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/15 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
            3D Showroom Garage
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Inspect specs, rotate 360°, customize, upgrade, and repair admin-published GLB vehicles.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={() => onRotateGarage(-0.55)}
              title="Rotate car left"
              className="rounded-md border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-amber-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onRotateGarage(0.55)}
              title="Rotate car right"
              className="rounded-md border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-amber-300"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>
          {isAdmin && (
            <button
              onClick={onOpenAdminCars}
              className="flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
            >
              <Shield className="h-3.5 w-3.5" />
              Add Car GLB (Admin)
            </button>
          )}
          <div className="flex rounded-lg border border-white/10 bg-zinc-900 p-0.5 text-xs">
            {(
              [
                ['cars', 'Cars', CarFront],
                ['customize', 'Style', Palette],
                ['upgrades', 'Tune', Wrench],
                ['wheels', 'Wheels', Cog],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                  tab === id ? 'bg-amber-500 text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loadProgress !== null && (
        <div className="border-b border-white/10 bg-zinc-900/90 px-6 py-2">
          <div className="flex items-center justify-between text-xs text-zinc-300">
            <span>Loading 3D vehicle model...</span>
            <span className="font-mono-tech text-amber-300">{Math.round(loadProgress)}%</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-gradient-to-r from-amber-600 to-yellow-300 transition-all"
              style={{ width: `${Math.min(100, loadProgress)}%` }}
            />
          </div>
        </div>
      )}

      <div className="track-scroll flex-1 overflow-y-auto px-6 py-5">
        {tab === 'cars' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              {cars.length === 0 ? (
                <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/35 bg-zinc-900/55 p-6 text-center">
                  <CarFront className="h-10 w-10 text-amber-400/70" />
                  <div className="mt-3 text-base font-semibold text-white">
                    No cars published yet
                  </div>
                  <p className="mt-1 max-w-sm text-xs text-zinc-400">
                    Only the game administrator can upload and add GLB cars to the game. Once published in the Admin Panel, they appear here for all players.
                  </p>
                  <button
                    onClick={onOpenAdminCars}
                    className="mt-4 flex items-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/15 px-5 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <Shield className="h-4 w-4" />
                    {isAdmin ? 'Upload GLB Cars in Admin Panel' : 'Admin Sign In'}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {cars.map((car) => {
                    const selected = activeCar?.id === car.id;
                    return (
                      <div
                        key={car.id}
                        className={`flex flex-col rounded-lg border p-4 text-left transition-colors ${
                          selected
                            ? 'border-amber-400 bg-zinc-900 text-white'
                            : 'border-white/10 bg-zinc-900/65 text-zinc-200 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            onClick={() => onSelectCar(car)}
                            disabled={loadingCar}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-semibold text-white"
                          >
                            <CarFront className="h-4 w-4 shrink-0 text-amber-400" />
                            <span className="truncate">{car.name}</span>
                          </button>

                          {selected && <Check className="h-4 w-4 shrink-0 text-amber-400" />}
                        </div>

                        <button
                          onClick={() => onSelectCar(car)}
                          disabled={loadingCar}
                          className="mt-1 text-left"
                        >
                          <div className="flex items-center justify-between text-[11px] text-zinc-400">
                            <span>{car.category}</span>
                            <span className="font-mono-tech uppercase text-amber-300/80">
                              {car.format}
                            </span>
                          </div>
                          <div className="mt-3 flex flex-col gap-1.5">
                            <StatBar label="Speed" value={car.topSpeed ?? 7} />
                            <StatBar label="Accel" value={car.acceleration ?? 7} />
                            <StatBar label="Handling" value={car.handling ?? 7} />
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-xl border border-amber-500/20 bg-zinc-900/65 p-5 lg:col-span-2">
              {activeCar ? (
                <>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-amber-400">
                      Active Vehicle
                    </div>
                    <div className="font-display mt-1 text-2xl font-bold text-white">
                      {activeCar.name}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-400">{activeCar.category}</div>
                    <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
                      <StatBar label="Speed" value={Math.min(10, (activeCar.topSpeed ?? 7) + Math.floor((upgrades.engine - 1) * 0.5))} />
                      <StatBar label="Accel" value={Math.min(10, (activeCar.acceleration ?? 7) + Math.floor((upgrades.engine - 1) * 0.5))} />
                      <StatBar label="Braking" value={Math.min(10, (activeCar.braking ?? 7) + Math.floor((upgrades.brakes - 1) * 0.5))} />
                      <StatBar label="Handling" value={Math.min(10, (activeCar.handling ?? 7) + Math.floor((upgrades.tires - 1) * 0.5))} />
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 font-mono-tech text-[11px]">
                      <span className="text-zinc-400">
                        Top Speed <strong className="text-white">{estSpeedKmh} km/h</strong>
                      </span>
                      <span className="text-zinc-400">
                        Power <strong className="text-amber-300">{estPowerHp} HP</strong>
                      </span>
                      <span className="text-zinc-400">
                        Weight <strong className="text-white">{estWeightKg} kg</strong>
                      </span>
                      <span className="text-zinc-400">
                        Damage <strong className={damagePct > 20 ? 'text-red-400' : 'text-emerald-400'}>{Math.round(damagePct)}%</strong>
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={onRepairCar}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-950/60"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    {damagePct > 1 ? `Repair Vehicle (${Math.round(damagePct)}%)` : 'Condition 100%'}
                  </button>
                </>
              ) : (
                <div className="my-auto text-center text-xs text-zinc-400">
                  Import or select a GLB car to view real specs & telemetry.
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'customize' && !allowCustomization && !isAdmin && (
          <div className="flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-white/10 bg-zinc-900/55 p-6 text-center">
            <Lock className="h-8 w-8 text-amber-400/70" />
            <div className="mt-3 text-sm font-semibold text-white">
              Car Customization Disabled
            </div>
            <p className="mt-1 max-w-sm text-xs text-zinc-400">
              The administrator has locked paint and body kit customization for players.
            </p>
          </div>
        )}

        {tab === 'customize' && (allowCustomization || isAdmin) && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <div>
                <div className="mb-2 text-xs font-medium text-zinc-300">Body Paint Finish</div>
                <div className="grid grid-cols-4 gap-2">
                  {CAR_PAINT_OPTIONS.map((opt) => (
                    <button
                      key={opt.hex}
                      onClick={() => onChangeCustomization({ ...customization, paintHex: opt.hex })}
                      title={opt.name}
                      className={`flex h-10 items-center justify-center rounded-md border ${
                        customization.paintHex === opt.hex
                          ? 'border-amber-300 ring-1 ring-amber-300'
                          : 'border-white/15 hover:border-white/40'
                      }`}
                      style={{ backgroundColor: opt.hex }}
                    >
                      {customization.paintHex === opt.hex && (
                        <Check
                          className={`h-4 w-4 ${
                            opt.hex === '#f4f4f5' || opt.hex === '#eab308' ? 'text-zinc-950' : 'text-white'
                          }`}
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-zinc-300">Wheel Rim Color</div>
                <div className="grid grid-cols-6 gap-2">
                  {RIM_COLORS.map((r) => (
                    <button
                      key={r.hex}
                      onClick={() => onChangeCustomization({ ...customization, rimColor: r.hex })}
                      title={r.name}
                      className={`flex h-9 items-center justify-center rounded-md border ${
                        customization.rimColor === r.hex ? 'border-amber-300 ring-1 ring-amber-300' : 'border-white/15'
                      }`}
                      style={{ backgroundColor: r.hex }}
                    >
                      {customization.rimColor === r.hex && (
                        <Check
                          className={`h-3.5 w-3.5 ${
                            r.hex === '#18181b' || r.hex === '#dc2626' ? 'text-white' : 'text-zinc-950'
                          }`}
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-2 text-xs font-medium text-zinc-300">Rear Spoiler</div>
                <div className="grid grid-cols-3 gap-2">
                  {([['none', 'None'], ['gt_wing', 'GT Wing'], ['ducktail', 'Ducktail']] as Array<[SpoilerStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => onChangeCustomization({ ...customization, spoiler: id })}
                      className={`rounded-lg border py-2.5 text-xs font-semibold ${
                        customization.spoiler === id
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-zinc-300">Body Kit</div>
                <div className="grid grid-cols-3 gap-2">
                  {([['stock', 'Stock'], ['street', 'Street'], ['widebody', 'Widebody']] as Array<[BodyKitStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => onChangeCustomization({ ...customization, bodyKit: id })}
                      className={`rounded-lg border py-2.5 text-xs font-semibold ${
                        customization.bodyKit === id
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-medium text-zinc-300">Wheel Style</div>
                <div className="grid grid-cols-3 gap-2">
                  {([['stock', 'Stock'], ['sport', 'Sport'], ['deep_dish', 'Deep Dish']] as Array<[WheelStyle, string]>).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => onChangeCustomization({ ...customization, wheelStyle: id })}
                      className={`rounded-lg border py-2.5 text-xs font-semibold ${
                        customization.wheelStyle === id
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'upgrades' && (
          <div className="space-y-4">
            <div className="mb-1 flex justify-end font-mono-tech text-xs text-amber-300">
              Balance: {credits.toLocaleString()} CR
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  ['engine', 'Engine & Turbo', 'Higher horsepower, torque & top speed'],
                  ['brakes', 'Carbon Brakes', 'Stronger stopping power & reduced lockup'],
                  ['suspension', 'Coilover Suspension', 'Reduced body roll & sharper stability'],
                  ['tires', 'Racing Slicks', 'Increased lateral grip & faster corner exit'],
                ] as Array<[keyof CarUpgrades, string, string]>
              ).map(([key, title, desc]) => {
                const lvl = upgrades[key];
                const maxed = lvl >= 5;
                const cost = UPGRADE_COST(lvl);
                const canAfford = credits >= cost;
                return (
                  <div
                    key={key}
                    className="flex flex-col justify-between rounded-lg border border-white/10 bg-zinc-900/65 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{title}</span>
                        <span className="font-mono-tech text-xs text-amber-400">Lv {lvl}/5</span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">{desc}</p>
                      <div className="mt-3 flex gap-1">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <span
                            key={i}
                            className={`h-1.5 flex-1 rounded-full ${
                              i <= lvl ? 'bg-amber-400' : 'bg-zinc-800'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <button
                      disabled={maxed || !canAfford}
                      onClick={() => onUpgradePart(key, cost)}
                      className="mt-4 w-full rounded-lg bg-amber-500 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                      {maxed ? 'MAX LEVEL' : `Upgrade · ${cost.toLocaleString()} CR`}
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              onClick={onRepairCar}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 py-3 text-sm font-semibold text-emerald-300 hover:bg-emerald-950/60"
            >
              <Wrench className="h-4 w-4" />
              Repair Body, Engine & Tires
            </button>
          </div>
        )}

        {tab === 'wheels' && (
          <div className="space-y-4">
            <p className="text-xs text-zinc-400">
              Uploaded GLB cars are auto-detected for wheel meshes. Assign each wheel pivot manually below if needed so front wheels steer and all four spin accurately.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {([['fl', 'Front Left Wheel (FL)'], ['fr', 'Front Right Wheel (FR)'], ['rl', 'Rear Left Wheel (RL)'], ['rr', 'Rear Right Wheel (RR)']] as Array<[keyof WheelMapping, string]>).map(([key, label]) => (
                <div key={key} className="rounded-lg border border-white/10 bg-zinc-900/65 p-3.5">
                  <label className="mb-1.5 block text-xs font-medium text-zinc-300">{label}</label>
                  <select
                    value={wheelMapping[key] || ''}
                    onChange={(e) => onApplyWheelMapping({ ...wheelMapping, [key]: e.target.value })}
                    className="w-full rounded-md border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="">Auto / Unassigned</option>
                    {availableNodes.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        {carError && (
          <div className="mt-4 rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200">
            {carError}
          </div>
        )}
      </div>
    </div>
  );
}
