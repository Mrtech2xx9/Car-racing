import { useState } from 'react';
import { CarFront, Check } from 'lucide-react';
import { CAR_CATEGORIES, CarModelSpec } from '../game/types';
import { AdSlot } from './AdSlot';

interface CarCollectionPanelProps {
  cars: CarModelSpec[];
  activeCarId: string | null;
  onSelectCar: (spec: CarModelSpec) => void;
  onOpenGarage: () => void;
}

export function CarCollectionPanel({
  cars,
  activeCarId,
  onSelectCar,
  onOpenGarage,
}: CarCollectionPanelProps) {
  const [category, setCategory] = useState<string>('All');

  const filtered = cars.filter((c) => {
    if (category === 'All') return true;
    if (category === 'Imported GLB Cars') return c.format !== 'builtin';
    return c.category.toLowerCase() === category.toLowerCase();
  });

  return (
    <div className="mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-500/15 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
            Car Collection
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Real imported GLB vehicles only — zero fake specifications.
          </p>
        </div>
        <button
          onClick={onOpenGarage}
          className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
        >
          Open Garage
        </button>
      </div>

      {/* Category tabs */}
      <div className="track-scroll flex gap-1.5 overflow-x-auto border-b border-white/10 px-6 py-3">
        {CAR_CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setCategory(cat)}
            className={`shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              category === cat
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-white/10 bg-zinc-900 text-zinc-400 hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="track-scroll flex-1 overflow-y-auto p-6">
        {filtered.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center">
            <CarFront className="h-9 w-9 text-zinc-500" />
            <div className="mt-3 text-sm font-semibold text-white">
              No vehicles in {category}
            </div>
            <p className="mt-1 max-w-sm text-xs text-zinc-400">
              Only the administrator can add GLB car models to the game.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((car) => {
              const selected = car.id === activeCarId;
              return (
                <div
                  key={car.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 ${
                    selected
                      ? 'border-amber-400 bg-zinc-900'
                      : 'border-white/10 bg-zinc-900/65'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono-tech text-[10px] uppercase text-amber-300">
                        {car.localIdb ? 'Local GLB' : car.format.toUpperCase()}
                      </span>
                      <span className="text-[11px] text-zinc-400">{car.category}</span>
                    </div>
                    <h3 className="mt-1 font-display text-xl font-bold text-white">
                      {car.name}
                    </h3>
                    <div className="mt-3 grid grid-cols-2 gap-2 font-mono-tech text-[11px] text-zinc-300">
                      <span>Speed: {car.topSpeed ?? 7}/10</span>
                      <span>Accel: {car.acceleration ?? 7}/10</span>
                      <span>Handling: {car.handling ?? 7}/10</span>
                      <span>Braking: {car.braking ?? 7}/10</span>
                    </div>
                  </div>
                  <button
                    onClick={() => onSelectCar(car)}
                    className={`mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold ${
                      selected
                        ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                        : 'bg-amber-500 text-zinc-950 hover:brightness-110'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5" />}
                    {selected ? 'Selected' : 'Select Car'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AdSlot placement="dealership_native" className="mb-3 px-6" />
    </div>
  );
}
