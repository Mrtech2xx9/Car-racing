import { CarFront, CloudSun, Flag, Loader2, Play, Users } from 'lucide-react';
import {
  CarModelSpec,
  GAME_MODES,
  GameMode,
  PhysicsAssists,
  TrackDefinition,
  WEATHER_PRESETS,
  WeatherPresetId,
  WeatherSettings,
} from '../game/types';

interface PreRacePanelProps {
  car: CarModelSpec | null;
  cars: CarModelSpec[];
  map: TrackDefinition;
  maps: TrackDefinition[];
  mode: GameMode;
  weather: WeatherSettings;
  assists: PhysicsAssists;
  aiDifficulty: 'easy' | 'medium' | 'hard';
  onSelectCar: (spec: CarModelSpec) => void;
  onSelectMap: (track: TrackDefinition) => void;
  onChangeMode: (mode: GameMode) => void;
  onChangeWeather: (w: WeatherSettings) => void;
  onChangeAssists: (a: PhysicsAssists) => void;
  onChangeAiDifficulty: (d: 'easy' | 'medium' | 'hard') => void;
  onStartRace: () => void;
  launchingPlay?: boolean;
}

export function PreRacePanel({
  car,
  cars,
  map,
  maps,
  mode,
  weather,
  assists,
  aiDifficulty,
  onSelectCar,
  onSelectMap,
  onChangeMode,
  onChangeWeather,
  onChangeAssists,
  onChangeAiDifficulty,
  onStartRace,
  launchingPlay = false,
}: PreRacePanelProps) {
  const modeMeta = GAME_MODES.find((m) => m.id === mode) || GAME_MODES[0];

  return (
    <div className="animate-screen-enter mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-500/15 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
            Pre-Race Setup
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Configure your vehicle, map, weather, time of day, and AI opponents before entering the grid.
          </p>
        </div>
        <button
          type="button"
          disabled={!car || launchingPlay}
          onClick={onStartRace}
          className="btn-feedback flex items-center gap-2 rounded-lg border border-amber-300/70 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 px-6 py-2.5 font-display text-sm font-bold tracking-wider text-zinc-950 hover:brightness-110 disabled:cursor-wait disabled:opacity-50"
        >
          {launchingPlay ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              LOADING...
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              START RACE
            </>
          )}
        </button>
      </div>

      <div className="track-scroll grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Vehicle */}
        <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/65 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <CarFront className="h-4 w-4" />
            Vehicle
          </div>
          <select
            value={car?.id || ''}
            onChange={(e) => {
              const found = cars.find((c) => c.id === e.target.value);
              if (found) onSelectCar(found);
            }}
            className="w-full rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            {cars.length === 0 && <option value="">No imported cars uploaded</option>}
            {cars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.format.toUpperCase()})
              </option>
            ))}
          </select>
          {car && (
            <div className="pt-1 font-mono-tech text-[11px] text-zinc-400">
              {car.powerHp ?? 540} HP · {car.weightKg ?? 1380} kg · {car.category}
            </div>
          )}
        </div>

        {/* Map & Mode */}
        <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/65 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <Flag className="h-4 w-4" />
            Map & Mode
          </div>
          <select
            value={mode}
            onChange={(e) => onChangeMode(e.target.value as GameMode)}
            className="w-full rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            {GAME_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
          {!modeMeta.usesOpenWorld && (
            <select
              value={map.id}
              onChange={(e) => {
                const found = maps.find((t) => t.id === e.target.value);
                if (found) onSelectMap(found);
              }}
              className="w-full rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-zinc-200"
            >
              {maps.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.lengthKm.toFixed(1)} km)
                </option>
              ))}
            </select>
          )}
          <div className="text-[11px] text-zinc-400">{modeMeta.tagline}</div>
        </div>

        {/* Weather & Time */}
        <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/65 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <CloudSun className="h-4 w-4" />
            Weather & Time
          </div>
          <select
            value={weather.preset}
            onChange={(e) => {
              const p = WEATHER_PRESETS[e.target.value as WeatherPresetId];
              if (p) onChangeWeather({ ...p.settings });
            }}
            className="w-full rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            {Object.entries(WEATHER_PRESETS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <div>
            <div className="flex justify-between text-[11px] text-zinc-400">
              <span>Time of Day</span>
              <span className="font-mono-tech text-zinc-200">
                {String(Math.floor(weather.timeOfDay)).padStart(2, '0')}:00
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={23.5}
              step={0.5}
              value={weather.timeOfDay}
              onChange={(e) => onChangeWeather({ ...weather, timeOfDay: Number(e.target.value) })}
              className="mt-1 w-full accent-amber-400"
            />
          </div>
        </div>

        {/* Opponents & Difficulty */}
        <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/65 p-4 md:col-span-2 lg:col-span-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <Users className="h-4 w-4" />
            Race Rules & AI Opponents
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <div className="mb-1 text-xs text-zinc-400">AI Difficulty</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['easy', 'medium', 'hard'] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => onChangeAiDifficulty(d)}
                    className={`rounded-md border py-2 text-xs font-semibold capitalize ${
                      aiDifficulty === d
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-zinc-950 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>AI Opponents</span>
                <span className="font-mono-tech text-white">{assists.aiOpponents}</span>
              </div>
              <input
                type="range"
                min={0}
                max={5}
                step={1}
                value={assists.aiOpponents}
                onChange={(e) =>
                  onChangeAssists({ ...assists, aiOpponents: Number(e.target.value) })
                }
                className="mt-2 w-full accent-amber-400"
              />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-zinc-400">
                <span>Race Laps</span>
                <span className="font-mono-tech text-white">{assists.laps}</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={assists.laps}
                onChange={(e) => onChangeAssists({ ...assists, laps: Number(e.target.value) })}
                className="mt-2 w-full accent-amber-400"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
