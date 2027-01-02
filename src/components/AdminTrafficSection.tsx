import { useState } from 'react';
import { CarFront, Plus, Save, Trash2 } from 'lucide-react';
import { updateAdminTrafficConfig } from '../game/catalogClient';
import {
  DEFAULT_TRAFFIC_COLOR_PALETTE,
  DEFAULT_TRAFFIC_CONFIG,
  ServerCarItem,
  TrafficConfig,
  TrafficDensity,
} from '../game/types';

interface AdminTrafficSectionProps {
  token: string;
  cars: ServerCarItem[];
  trafficConfig?: TrafficConfig;
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminTrafficSection({
  token,
  cars,
  trafficConfig,
  onRefresh,
  onSuccess,
  onError,
}: AdminTrafficSectionProps) {
  const [cfg, setCfg] = useState<TrafficConfig>(trafficConfig ?? DEFAULT_TRAFFIC_CONFIG);
  const [newHex, setNewHex] = useState('#e11d48');
  const [busy, setBusy] = useState(false);

  const toggleCar = (carId: string) => {
    setCfg((prev) => {
      const exists = prev.enabledCarIds.includes(carId);
      return {
        ...prev,
        enabledCarIds: exists
          ? prev.enabledCarIds.filter((id) => id !== carId)
          : [...prev.enabledCarIds, carId],
      };
    });
  };

  const addColor = () => {
    const clean = newHex.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(clean)) return;
    if (cfg.colorPalette.includes(clean)) return;
    setCfg((prev) => ({ ...prev, colorPalette: [...prev.colorPalette, clean] }));
  };

  const removeColor = (hex: string) => {
    if (cfg.colorPalette.length <= 1) return;
    setCfg((prev) => ({ ...prev, colorPalette: prev.colorPalette.filter((c) => c !== hex) }));
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      await updateAdminTrafficConfig(token, cfg);
      await onRefresh();
      onSuccess('Saved AI civilian traffic settings (strictly separate from racing opponent AI).');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save traffic settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <CarFront className="h-4 w-4 text-emerald-400" />
              AI Civilian Traffic Manager
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              Controls lane-following Open World civilian cars with multi-color variants of the same model. Racing opponent AI stays completely separate.
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            Save Traffic Config
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 p-3 text-xs text-white">
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => setCfg((p) => ({ ...p, enabled: e.target.checked }))}
            />
            Enable Civilian Traffic
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 p-3 text-xs text-white">
            <input
              type="checkbox"
              checked={cfg.allowMultiColorSameModel}
              onChange={(e) => setCfg((p) => ({ ...p, allowMultiColorSameModel: e.target.checked }))}
            />
            Multi-Color Same Model
          </label>
          <label className="text-[11px] text-zinc-400">
            Density Preset
            <select
              value={cfg.density}
              onChange={(e) => setCfg((p) => ({ ...p, density: e.target.value as TrafficDensity }))}
              className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="off">Off</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-[11px] text-zinc-400">
            Target Count: <span className="text-white">{cfg.vehicleCount}</span>
            <input
              type="range"
              min={0}
              max={240}
              step={4}
              value={cfg.vehicleCount}
              onChange={(e) => setCfg((p) => ({ ...p, vehicleCount: Number(e.target.value) }))}
              className="mt-1 w-full"
            />
          </label>
          <label className="text-[11px] text-zinc-400">
            Speed Multiplier: <span className="text-white">{cfg.speedMultiplier.toFixed(1)}x</span>
            <input
              type="range"
              min={0.3}
              max={2.0}
              step={0.1}
              value={cfg.speedMultiplier}
              onChange={(e) => setCfg((p) => ({ ...p, speedMultiplier: Number(e.target.value) }))}
              className="mt-1 w-full"
            />
          </label>
          <label className="text-[11px] text-zinc-400">
            Spawn Distance (m): <span className="text-white">{cfg.spawnDistance}</span>
            <input
              type="range"
              min={100}
              max={700}
              step={20}
              value={cfg.spawnDistance}
              onChange={(e) =>
                setCfg((p) => ({
                  ...p,
                  spawnDistance: Number(e.target.value),
                  despawnDistance: Math.max(p.despawnDistance, Number(e.target.value) + 60),
                }))
              }
              className="mt-1 w-full"
            />
          </label>
          <label className="text-[11px] text-zinc-400">
            Despawn Distance (m): <span className="text-white">{cfg.despawnDistance}</span>
            <input
              type="range"
              min={160}
              max={1000}
              step={20}
              value={cfg.despawnDistance}
              onChange={(e) =>
                setCfg((p) => ({
                  ...p,
                  despawnDistance: Math.max(p.spawnDistance + 40, Number(e.target.value)),
                }))
              }
              className="mt-1 w-full"
            />
          </label>
        </div>
      </div>

      {/* Multi-color Palette */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            Civilian Traffic Color Palette ({cfg.colorPalette.length} colors)
          </h4>
          <button
            onClick={() => setCfg((p) => ({ ...p, colorPalette: [...DEFAULT_TRAFFIC_COLOR_PALETTE] }))}
            className="text-[11px] text-sky-400 hover:underline"
          >
            Reset Defaults
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {cfg.colorPalette.map((hex) => (
            <div
              key={hex}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-[11px] text-zinc-200"
            >
              <span className="h-3.5 w-3.5 rounded-full border border-white/30" style={{ backgroundColor: hex }} />
              {hex}
              <button onClick={() => removeColor(hex)} className="text-zinc-500 hover:text-red-400">
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
          <div className="inline-flex items-center gap-1.5">
            <input
              type="color"
              value={newHex}
              onChange={(e) => setNewHex(e.target.value)}
              className="h-7 w-9 cursor-pointer rounded border border-white/20 bg-transparent"
            />
            <button
              onClick={addColor}
              className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white hover:bg-white/10"
            >
              <Plus className="h-3 w-3" /> Add
            </button>
          </div>
        </div>
      </div>

      {/* Vehicle Pool Selection */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            Active Traffic Vehicle Pool
          </h4>
          <span className="text-[11px] text-zinc-400">
            {cfg.enabledCarIds.length === 0
              ? 'All published imported cars enabled'
              : `${cfg.enabledCarIds.length} car(s) selected`}
          </span>
        </div>
        {cars.length === 0 ? (
          <p className="mt-2 text-xs text-zinc-500">
            No imported GLB cars available yet. Upload cars via Universal Bulk Import or Bulk GLB Import to populate civilian traffic.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {cars.map((car) => {
              const checked = cfg.enabledCarIds.length === 0 || cfg.enabledCarIds.includes(car.id);
              return (
                <label
                  key={car.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white hover:border-white/25"
                >
                  <input
                    type="checkbox"
                    checked={cfg.enabledCarIds.includes(car.id)}
                    onChange={() => toggleCar(car.id)}
                  />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{car.name}</div>
                    <div className="text-[10px] text-zinc-400">
                      {car.category} • {checked ? 'In traffic' : 'Excluded'}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
