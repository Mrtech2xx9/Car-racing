import { useEffect, useState } from 'react';
import { RefreshCw, Save, Sliders, TrendingUp } from 'lucide-react';
import {
  fetchAdminUpgradeProgression,
  recalculateAdminUpgradeLimits,
  updateAdminCarUpgradeConfig,
  updateAdminUpgradePolicy,
} from '../game/catalogClient';
import { ServerCarItem } from '../game/types';
import {
  CarUpgradeConfig,
  DEFAULT_UPGRADE_POLICY,
  UPGRADE_PART_KEYS,
  UPGRADE_PART_META,
  UpgradeFormulaMode,
  UpgradeProgressionPolicy,
  UpgradeRarityKey,
  computeMaxUpgradeLevelForPosition,
  computeUpgradeStepCost,
} from '../game/upgradeProgression';

interface UpgradeProgressionSectionProps {
  token: string;
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const RARITIES: UpgradeRarityKey[] = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'];

export function UpgradeProgressionSection({
  token,
  onRefresh,
  onSuccess,
  onError,
}: UpgradeProgressionSectionProps) {
  const [policy, setPolicy] = useState<UpgradeProgressionPolicy>(DEFAULT_UPGRADE_POLICY);
  const [cars, setCars] = useState<ServerCarItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Partial<CarUpgradeConfig>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminUpgradeProgression(token);
      setPolicy(data.upgradePolicy);
      setCars(
        [...data.cars].sort(
          (a, b) => (a.upgradeConfig?.uploadPosition ?? 1) - (b.upgradeConfig?.uploadPosition ?? 1)
        )
      );
      setDrafts({});
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load upgrade progression.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleSavePolicy = async () => {
    setSaving(true);
    try {
      const saved = await updateAdminUpgradePolicy(token, policy);
      setPolicy(saved);
      await onRefresh();
      onSuccess('Upgrade progression policy saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save policy.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecalculate = async (respectManual: boolean) => {
    setSaving(true);
    try {
      const res = await recalculateAdminUpgradeLimits(token, respectManual);
      setCars(
        [...res.cars].sort(
          (a, b) => (a.upgradeConfig?.uploadPosition ?? 1) - (b.upgradeConfig?.uploadPosition ?? 1)
        )
      );
      setDrafts({});
      await onRefresh();
      onSuccess(
        `Updated limits for ${res.updatedCount} cars. Existing player upgrades were preserved.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Recalculation failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCar = async (car: ServerCarItem) => {
    const patch = drafts[car.id];
    if (!patch) return;
    setSaving(true);
    try {
      const updated = await updateAdminCarUpgradeConfig(token, car.id, {
        ...patch,
        manualOverride: true,
      });
      setCars((prev) => prev.map((c) => (c.id === car.id ? updated : c)));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[car.id];
        return next;
      });
      await onRefresh();
      onSuccess(`Saved upgrade settings for ${car.name}. Existing player upgrades preserved.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save car upgrade config.');
    } finally {
      setSaving(false);
    }
  };

  const setDraft = (carId: string, patch: Partial<CarUpgradeConfig>) => {
    setDrafts((prev) => ({ ...prev, [carId]: { ...(prev[carId] || {}), ...patch } }));
  };

  const previewPositions = [1, 2, 3, 4, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

  if (loading) {
    return (
      <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-6 text-center text-xs text-zinc-400">
        Loading Upgrade Progression Manager...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-white">
            <TrendingUp className="h-5 w-5 text-amber-400" />
            Automatic Upgrade Progression Manager (100 Cars)
          </h3>
          <p className="text-xs text-zinc-400">
            Configure max levels, pricing curves, performance gains per level, grade limits, and
            per-car max speed caps without resetting existing player upgrades.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={saving}
            onClick={() => void handleRecalculate(true)}
            className="flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-950/60 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-900/70 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Apply Formula (Keep Manual)
          </button>
          <button
            disabled={saving}
            onClick={() => void handleSavePolicy()}
            className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            Save Policy
          </button>
        </div>
      </div>

      {/* Global Formula & Pricing Controls */}
      <div className="grid gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4 md:grid-cols-3">
        <label className="text-[11px] text-zinc-300">
          Progression Formula
          <select
            value={policy.formulaMode}
            onChange={(e) =>
              setPolicy((p) => ({ ...p, formulaMode: e.target.value as UpgradeFormulaMode }))
            }
            className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="table">100-Car Progression Table (Default)</option>
            <option value="linear">Linear (Start → Max)</option>
            <option value="exponential">Exponential Curve</option>
          </select>
        </label>
        <label className="text-[11px] text-zinc-300">
          Base Price (Lv 1 → Lv 2 Coins)
          <input
            type="number"
            min={50}
            step={50}
            value={policy.basePrice}
            onChange={(e) => setPolicy((p) => ({ ...p, basePrice: Number(e.target.value) || 500 }))}
            className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 font-mono-tech text-xs text-white"
          />
        </label>
        <label className="text-[11px] text-zinc-300">
          Price Increase per Level (+Coins)
          <input
            type="number"
            min={0}
            step={50}
            value={policy.priceStep}
            onChange={(e) => setPolicy((p) => ({ ...p, priceStep: Number(e.target.value) || 0 }))}
            className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 font-mono-tech text-xs text-white"
          />
        </label>
        <label className="text-[11px] text-zinc-300">
          Exponential Multiplier (1.00 = linear)
          <input
            type="number"
            min={1}
            max={2}
            step={0.01}
            value={policy.priceMultiplier}
            onChange={(e) =>
              setPolicy((p) => ({ ...p, priceMultiplier: Number(e.target.value) || 1 }))
            }
            className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 font-mono-tech text-xs text-white"
          />
        </label>
        <label className="text-[11px] text-zinc-300">
          Car Position Price Scaling (+%/car)
          <input
            type="number"
            min={0}
            max={0.25}
            step={0.005}
            value={policy.positionPriceScale}
            onChange={(e) =>
              setPolicy((p) => ({ ...p, positionPriceScale: Number(e.target.value) || 0 }))
            }
            className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 font-mono-tech text-xs text-white"
          />
        </label>
        <label className="flex items-center gap-2 self-end pb-1.5 text-xs text-zinc-200">
          <input
            type="checkbox"
            checked={policy.enforceGradeLimit}
            onChange={(e) => setPolicy((p) => ({ ...p, enforceGradeLimit: e.target.checked }))}
          />
          Enforce Grade-Based Level Caps
        </label>
      </div>

      {/* Category Gains & Price Factors */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="mb-2.5 flex items-center gap-2 font-display text-xs font-bold tracking-wider text-amber-300">
          <Sliders className="h-3.5 w-3.5" />
          PERFORMANCE GAIN & PRICE FACTOR PER CATEGORY
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {UPGRADE_PART_KEYS.map((part) => (
            <div key={part} className="rounded-lg border border-white/10 bg-zinc-950/75 p-2.5">
              <div className="text-xs font-bold text-white">{UPGRADE_PART_META[part].title}</div>
              <div className="text-[10px] text-zinc-400">{UPGRADE_PART_META[part].effectLabel}</div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <label className="text-[9px] text-zinc-400">
                  Gain % / Lv
                  <input
                    type="number"
                    min={0.2}
                    max={12}
                    step={0.1}
                    value={policy.gainPerLevelPct[part]}
                    onChange={(e) =>
                      setPolicy((p) => ({
                        ...p,
                        gainPerLevelPct: {
                          ...p.gainPerLevelPct,
                          [part]: Number(e.target.value) || 0.5,
                        },
                      }))
                    }
                    className="mt-0.5 w-full rounded border border-white/15 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-white"
                  />
                </label>
                <label className="text-[9px] text-zinc-400">
                  Price Factor
                  <input
                    type="number"
                    min={0.2}
                    max={5}
                    step={0.05}
                    value={policy.categoryPriceFactors[part]}
                    onChange={(e) =>
                      setPolicy((p) => ({
                        ...p,
                        categoryPriceFactors: {
                          ...p.categoryPriceFactors,
                          [part]: Number(e.target.value) || 1,
                        },
                      }))
                    }
                    className="mt-0.5 w-full rounded border border-white/15 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-white"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Grade-Based Restrictions */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="mb-2 font-display text-xs font-bold tracking-wider text-amber-300">
          GRADE-BASED MAXIMUM UPGRADE LEVELS
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {RARITIES.map((rk) => (
            <label key={rk} className="rounded-lg border border-white/10 bg-zinc-950/75 p-2 text-[10px] text-zinc-300">
              {rk}
              <input
                type="number"
                min={1}
                max={60}
                value={policy.gradeMaxLevels[rk]}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    gradeMaxLevels: {
                      ...p.gradeMaxLevels,
                      [rk]: Math.max(1, Math.min(60, Number(e.target.value) || 1)),
                    },
                  }))
                }
                className="mt-1 w-full rounded border border-white/15 bg-zinc-900 px-2 py-1 font-mono-tech text-xs text-white"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Live 100-Car Progression Preview */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="mb-2 font-display text-xs font-bold tracking-wider text-sky-300">
          DEFAULT 100-CAR PROGRESSION & PRICING PREVIEW
        </div>
        <div className="flex flex-wrap gap-1.5">
          {previewPositions.map((pos) => {
            const maxLv = computeMaxUpgradeLevelForPosition(pos, policy);
            const lv1Cost = computeUpgradeStepCost(1, 'engine', { upgradeConfig: { uploadPosition: pos, maxLevel: maxLv } }, policy);
            return (
              <div
                key={pos}
                className="rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-center font-mono-tech text-[10px]"
              >
                <div className="text-zinc-400">Car {String(pos).padStart(2, '0')}</div>
                <div className="font-bold text-amber-300">Lv {maxLv}</div>
                <div className="text-[9px] text-emerald-300">{lv1Cost.toLocaleString()}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Per-Car Manual Editor */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="mb-2 font-display text-xs font-bold tracking-wider text-white">
          PER-CAR UPGRADE LIMITS & MAX SPEED ({cars.length} CARS)
        </div>
        {cars.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-400">
            No GLB cars uploaded yet. Upload cars in Car GLB Manager to automatically assign upgrade limits.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-white/10 text-[10px] uppercase text-zinc-400">
                <tr>
                  <th className="py-2 pr-2">Pos</th>
                  <th className="py-2 pr-2">Vehicle</th>
                  <th className="py-2 pr-2">Rarity</th>
                  <th className="py-2 pr-2">Max Level</th>
                  <th className="py-2 pr-2">Price Mult</th>
                  <th className="py-2 pr-2">Max Speed (km/h)</th>
                  <th className="py-2 pr-2">Gain Mult</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {cars.map((car) => {
                  const cfg = car.upgradeConfig || {
                    uploadPosition: 1,
                    maxLevel: 3,
                    maxSpeedAfterUpgradesKmh: 356,
                    priceMultiplier: 1,
                    gainMultiplier: 1,
                  };
                  const d = drafts[car.id] || {};
                  const posVal = d.uploadPosition ?? cfg.uploadPosition;
                  const maxLvVal = d.maxLevel ?? cfg.maxLevel;
                  const priceMultVal = d.priceMultiplier ?? cfg.priceMultiplier ?? 1;
                  const maxSpdVal = d.maxSpeedAfterUpgradesKmh ?? cfg.maxSpeedAfterUpgradesKmh ?? 360;
                  const gainMultVal = d.gainMultiplier ?? cfg.gainMultiplier ?? 1;
                  const dirty = Boolean(drafts[car.id]);

                  return (
                    <tr key={car.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-2">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={posVal}
                          onChange={(e) =>
                            setDraft(car.id, { uploadPosition: Number(e.target.value) || 1 })
                          }
                          className="w-14 rounded border border-white/15 bg-zinc-950 px-1.5 py-1 font-mono-tech text-[11px] text-white"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <div className="font-semibold text-white">{car.name}</div>
                        <div className="text-[10px] text-zinc-500">
                          {car.category}
                          {cfg.manualOverride ? ' · Manual' : ' · Auto'}
                        </div>
                      </td>
                      <td className="py-2 pr-2 text-[10px] font-bold text-amber-300">
                        {car.rarity || 'RARE'}
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={maxLvVal}
                          onChange={(e) =>
                            setDraft(car.id, { maxLevel: Number(e.target.value) || 1 })
                          }
                          className="w-16 rounded border border-white/15 bg-zinc-950 px-1.5 py-1 font-mono-tech text-[11px] text-amber-300"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="number"
                          min={0.25}
                          max={10}
                          step={0.05}
                          value={priceMultVal}
                          onChange={(e) =>
                            setDraft(car.id, { priceMultiplier: Number(e.target.value) || 1 })
                          }
                          className="w-16 rounded border border-white/15 bg-zinc-950 px-1.5 py-1 font-mono-tech text-[11px] text-white"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="number"
                          min={150}
                          max={500}
                          step={5}
                          value={maxSpdVal}
                          onChange={(e) =>
                            setDraft(car.id, {
                              maxSpeedAfterUpgradesKmh: Number(e.target.value) || 350,
                            })
                          }
                          className="w-20 rounded border border-white/15 bg-zinc-950 px-1.5 py-1 font-mono-tech text-[11px] text-sky-300"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="number"
                          min={0.3}
                          max={3}
                          step={0.1}
                          value={gainMultVal}
                          onChange={(e) =>
                            setDraft(car.id, { gainMultiplier: Number(e.target.value) || 1 })
                          }
                          className="w-16 rounded border border-white/15 bg-zinc-950 px-1.5 py-1 font-mono-tech text-[11px] text-emerald-300"
                        />
                      </td>
                      <td className="py-2 text-right">
                        <button
                          disabled={!dirty || saving}
                          onClick={() => void handleSaveCar(car)}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                        >
                          Save
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
