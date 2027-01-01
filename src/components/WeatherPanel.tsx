import { computeWeatherPhysics } from '../game/physics';
import {
  PhysicsAssists,
  WEATHER_PRESETS,
  WeatherPresetId,
  WeatherSettings,
} from '../game/types';

interface WeatherPanelProps {
  weather: WeatherSettings;
  assists: PhysicsAssists;
  onChangeWeather: (w: WeatherSettings) => void;
  onChangeAssists: (a: PhysicsAssists) => void;
  isLockedByHost?: boolean;
}

const PRESET_LIST: WeatherPresetId[] = [
  'clear',
  'sunset',
  'overcast',
  'light_rain',
  'storm',
  'fog',
  'snow',
  'night',
];

function formatHour(h: number): string {
  const hh = Math.floor(h) % 24;
  const mm = Math.round((h - Math.floor(h)) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function WeatherPanel({
  weather,
  assists,
  onChangeWeather,
  onChangeAssists,
  isLockedByHost,
}: WeatherPanelProps) {
  const phys = computeWeatherPhysics(weather);
  const gripPercent = Math.round((phys.asphaltGrip / 1.06) * 100);

  const update = (patch: Partial<WeatherSettings>) => {
    if (isLockedByHost) return;
    onChangeWeather({ ...weather, ...patch });
  };

  return (
    <div className="mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/12 bg-zinc-950/92 shadow-2xl">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 px-6 py-5">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
            Weather &amp; Vehicle Setup
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Changes update 3D lighting, precipitation, surface reflections, and tire grip live.
            {isLockedByHost ? ' Controlled by the room host.' : ''}
          </p>
        </div>
        <div className="text-right font-mono-tech">
          <div className="text-xs text-zinc-400">Estimated Tarmac Grip</div>
          <div
            className={`text-xl font-semibold ${
              gripPercent >= 80
                ? 'text-emerald-400'
                : gripPercent >= 58
                  ? 'text-amber-400'
                  : 'text-red-400'
            }`}
          >
            {phys.asphaltGrip.toFixed(2)} g · {gripPercent}%
          </div>
        </div>
      </div>

      <div className="track-scroll flex-1 overflow-y-auto px-6 py-5">
        {/* Preset Selector */}
        <div className="mb-6">
          <div className="mb-2.5 text-sm font-medium text-zinc-200">Conditions</div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {PRESET_LIST.map((pid) => {
              const p = WEATHER_PRESETS[pid];
              const active = weather.preset === pid;
              return (
                <button
                  key={pid}
                  disabled={isLockedByHost}
                  onClick={() => onChangeWeather({ ...p.settings })}
                  className={`rounded-lg border px-3.5 py-3 text-left transition-colors ${
                    active
                      ? 'border-red-500 bg-zinc-900 text-white'
                      : 'border-white/10 bg-zinc-900/60 text-zinc-300 hover:border-white/25 hover:bg-zinc-900'
                  } ${isLockedByHost ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  <div className="text-sm font-semibold">{p.label}</div>
                  <div className="mt-0.5 text-xs text-zinc-400">{p.summary}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Fine-Grained Weather Sliders */}
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 border-t border-white/10 pt-5 md:grid-cols-2">
          <div>
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">Time of Day</span>
              <span className="font-mono-tech text-white">{formatHour(weather.timeOfDay)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={24}
              step={0.1}
              disabled={isLockedByHost}
              value={weather.timeOfDay}
              onChange={(e) => update({ timeOfDay: Number(e.target.value) })}
              className="apex-slider"
            />
          </div>

          <div>
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">Rain Intensity</span>
              <span className="font-mono-tech text-white">{Math.round(weather.rain * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              disabled={isLockedByHost}
              value={weather.rain}
              onChange={(e) => update({ rain: Number(e.target.value) })}
              className="apex-slider"
            />
          </div>

          <div>
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">Snowfall &amp; Ice</span>
              <span className="font-mono-tech text-white">{Math.round(weather.snow * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              disabled={isLockedByHost}
              value={weather.snow}
              onChange={(e) => update({ snow: Number(e.target.value) })}
              className="apex-slider"
            />
          </div>

          <div>
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">Fog Density</span>
              <span className="font-mono-tech text-white">{Math.round(weather.fog * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              disabled={isLockedByHost}
              value={weather.fog}
              onChange={(e) => update({ fog: Number(e.target.value) })}
              className="apex-slider"
            />
          </div>

          <div>
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">Crosswind Speed</span>
              <span className="font-mono-tech text-white">{Math.round(weather.windSpeed)} km/h</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              disabled={isLockedByHost}
              value={weather.windSpeed}
              onChange={(e) => update({ windSpeed: Number(e.target.value) })}
              className="apex-slider"
            />
          </div>

          <div>
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-zinc-300">Track Surface Temp</span>
              <span className="font-mono-tech text-white">{Math.round(weather.trackTemp)}°C</span>
            </div>
            <input
              type="range"
              min={-10}
              max={55}
              step={1}
              disabled={isLockedByHost}
              value={weather.trackTemp}
              onChange={(e) => update({ trackTemp: Number(e.target.value) })}
              className="apex-slider"
            />
          </div>
        </div>

        {/* Driving Physics & Race Format */}
        <div className="mt-6 border-t border-white/10 pt-5">
          <div className="mb-3 text-sm font-medium text-zinc-200">
            Driving Physics &amp; Race Format
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => onChangeAssists({ ...assists, abs: !assists.abs })}
              className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                assists.abs
                  ? 'border-red-500 bg-zinc-900 text-white'
                  : 'border-white/12 bg-zinc-900/50 text-zinc-400 hover:text-white'
              }`}
            >
              ABS Brakes: {assists.abs ? 'On' : 'Off'}
            </button>
            <button
              onClick={() => onChangeAssists({ ...assists, tcs: !assists.tcs })}
              className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                assists.tcs
                  ? 'border-red-500 bg-zinc-900 text-white'
                  : 'border-white/12 bg-zinc-900/50 text-zinc-400 hover:text-white'
              }`}
            >
              Traction Control: {assists.tcs ? 'On' : 'Off'}
            </button>
            <button
              onClick={() => onChangeAssists({ ...assists, autoGear: !assists.autoGear })}
              className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                assists.autoGear
                  ? 'border-red-500 bg-zinc-900 text-white'
                  : 'border-white/12 bg-zinc-900/50 text-zinc-400 hover:text-white'
              }`}
            >
              Transmission: {assists.autoGear ? 'Auto' : 'Manual (Q/E)'}
            </button>

            <div className="flex items-center gap-2 rounded-lg border border-white/12 bg-zinc-900/60 px-3 py-1.5 text-sm">
              <span className="text-zinc-400">Laps</span>
              <select
                value={assists.laps}
                onChange={(e) => onChangeAssists({ ...assists, laps: Number(e.target.value) })}
                className="bg-transparent font-mono-tech font-medium text-white focus:outline-none"
              >
                {[1, 2, 3, 5, 8, 10].map((l) => (
                  <option key={l} value={l} className="bg-zinc-900">
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-white/12 bg-zinc-900/60 px-3 py-1.5 text-sm">
              <span className="text-zinc-400">AI Cars</span>
              <select
                value={assists.aiOpponents}
                onChange={(e) =>
                  onChangeAssists({ ...assists, aiOpponents: Number(e.target.value) })
                }
                className="bg-transparent font-mono-tech font-medium text-white focus:outline-none"
              >
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n} className="bg-zinc-900">
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {phys.standingWater > 0.45 && (
            <p className="mt-3 text-xs text-amber-400">
              Standing water detected — aquaplaning risk increases above 112 km/h on wet asphalt.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
