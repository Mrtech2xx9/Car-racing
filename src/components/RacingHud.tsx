import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CarFront,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Smartphone,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import {
  CameraMode,
  CarControls,
  CarTelemetry,
  TrackDefinition,
  WeatherSettings,
  WEATHER_PRESETS,
} from '../game/types';
import { AdSlot } from './AdSlot';

export interface LeaderboardEntry {
  id: string;
  name: string;
  color: string;
  isLocal: boolean;
  lap: number;
  progress: number;
  speedKmh: number;
  finished: boolean;
  finishTimeMs: number | null;
}

type TouchAction =
  | 'steerLeft'
  | 'steerRight'
  | 'throttle'
  | 'brake'
  | 'reverse'
  | 'handbrake'
  | 'nos'
  | 'shiftUp'
  | 'shiftDown'
  | 'horn';

interface RacingHudProps {
  track: TrackDefinition;
  weather: WeatherSettings;
  telemetry: CarTelemetry;
  leaderboard: LeaderboardEntry[];
  miniMapDots: Array<{ id: string; color: string; x: number; z: number; isLocal: boolean }>;
  cameraMode: CameraMode;
  headlightOverride: 'auto' | 'on' | 'off';
  muted: boolean;
  paused: boolean;
  autoGear: boolean;
  showMobileControls: boolean;
  steeringMode?: 'buttons' | 'wheel' | 'tilt';
  tiltNeedsPermission?: boolean;
  speedUnit: 'kmh' | 'mph';
  buttonSize: 'sm' | 'md' | 'lg';
  buttonPosition: 'compact' | 'standard' | 'wide';
  buttonOpacity?: number;
  countdown: number | null;
  goBanner: boolean;
  allowWeatherChange?: boolean;
  inOpenWorld?: boolean;
  eventBanner?: string | null;
  multiplayerPingMs?: number | null;
  onCycleCamera: () => void;
  onCycleHeadlights: () => void;
  onToggleAutoGear: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onOpenWeather: () => void;
  onOpenSettings: () => void;
  onOpenGarage: () => void;
  onRepairCar: () => void;
  onRestart: () => void;
  onExit: () => void;
  onRequestTiltPermission?: () => void;
  onTouchControl: (patch: Partial<CarControls>) => void;
}

export function formatRaceTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalSec = Math.max(0, ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = Math.floor(totalSec % 60);
  const centi = Math.floor((ms % 1000) / 10);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(centi).padStart(2, '0')}`;
}

function safeNum(val: number | null | undefined, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function createEmptyPointerSets(): Record<TouchAction, Set<number>> {
  return {
    steerLeft: new Set(),
    steerRight: new Set(),
    throttle: new Set(),
    brake: new Set(),
    reverse: new Set(),
    handbrake: new Set(),
    nos: new Set(),
    shiftUp: new Set(),
    shiftDown: new Set(),
    horn: new Set(),
  };
}

const INITIAL_PRESSED: Record<TouchAction, boolean> = {
  steerLeft: false,
  steerRight: false,
  throttle: false,
  brake: false,
  reverse: false,
  handbrake: false,
  nos: false,
  shiftUp: false,
  shiftDown: false,
  horn: false,
};

const MultiTouchButton = memo(function MultiTouchButton({
  action,
  label,
  pressed,
  className,
  style,
  onBindPointer,
  onUnbindPointer,
}: {
  action: TouchAction;
  label: React.ReactNode;
  pressed: boolean;
  className: string;
  style?: React.CSSProperties;
  onBindPointer: (action: TouchAction, pointerId: number) => void;
  onUnbindPointer: (action: TouchAction, pointerId: number) => void;
}) {
  return (
    <button
      type="button"
      data-action={action}
      data-pressed={pressed ? 'true' : 'false'}
      style={style}
      onContextMenu={(e) => e.preventDefault()}
      onSelectCapture={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore browsers rejecting synthetic pointer capture
        }
        onBindPointer(action, e.pointerId);
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore
        }
        onUnbindPointer(action, e.pointerId);
      }}
      onPointerCancel={(e) => {
        e.preventDefault();
        onUnbindPointer(action, e.pointerId);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
          onUnbindPointer(action, e.pointerId);
        }
      }}
      onLostPointerCapture={(e) => onUnbindPointer(action, e.pointerId)}
      className={`touch-drive-btn ${className}`}
    >
      <span className="pointer-events-none flex items-center justify-center">{label}</span>
    </button>
  );
});

/** Glowing electric-blue bottle SVG matching the Nitro icon */
function NitroBottleIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 48" fill="none" className={className}>
      <rect x="12" y="2" width="8" height="4" rx="1.2" stroke="#38bdf8" strokeWidth="2.2" fill="#0ea5e9" fillOpacity="0.35" />
      <path d="M13 6h6l2 5H11l2-5z" stroke="#7dd3fc" strokeWidth="2" fill="#0284c7" fillOpacity="0.4" />
      <rect x="7" y="11" width="18" height="31" rx="6" stroke="#38bdf8" strokeWidth="2.4" fill="#0369a1" fillOpacity="0.55" />
      <path d="M13 22v10M19 22v10M13 27h6" stroke="#e0f2fe" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Crisp disc brake rotor SVG matching the reference BRAKE pedal */
function DiscBrakeIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className}>
      <circle cx="24" cy="24" r="16" stroke="#ffffff" strokeWidth="3.5" />
      <circle cx="24" cy="24" r="7" stroke="#ffffff" strokeWidth="2.8" />
      <circle cx="24" cy="24" r="2.2" fill="#ffffff" />
      <path d="M35 11 A18 18 0 0 1 39 33" stroke="#7dd3fc" strokeWidth="4.2" strokeLinecap="round" />
      <circle cx="24" cy="12" r="1.4" fill="#ffffff" />
      <circle cx="24" cy="36" r="1.4" fill="#ffffff" />
      <circle cx="12" cy="24" r="1.4" fill="#ffffff" />
      <circle cx="36" cy="24" r="1.4" fill="#ffffff" />
    </svg>
  );
}

/** Crisp double upward chevron SVG matching the reference ACCELERATOR pedal */
function DoubleAccelChevronIcon({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className}>
      <path d="M11 23L24 10L37 23" stroke="#ffffff" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11 36L24 23L37 36" stroke="#ffffff" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Crisp (!) handbrake symbol SVG */
function HandbrakeCircleIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className}>
      <path d="M11 12 A17 17 0 0 0 11 36" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M37 12 A17 17 0 0 1 37 36" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="24" cy="24" r="11" stroke="#ffffff" strokeWidth="3" />
      <path d="M24 18v7" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="24" cy="29.5" r="1.8" fill="#ffffff" />
    </svg>
  );
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  close: 'Close',
  far: 'Far',
  hood: 'Hood',
  cockpit: 'Cockpit',
  front: 'Front',
  side: 'Side',
  rear: 'Rear',
  orbit: 'Orbit',
};

export const RacingHud = memo(function RacingHud({
  track,
  weather,
  telemetry,
  leaderboard,
  miniMapDots,
  cameraMode,
  headlightOverride,
  muted,
  paused,
  autoGear,
  showMobileControls,
  steeringMode = 'buttons',
  tiltNeedsPermission = false,
  speedUnit,
  buttonSize,
  buttonPosition,
  buttonOpacity = 0.92,
  countdown,
  goBanner,
  allowWeatherChange = true,
  inOpenWorld = false,
  eventBanner = null,
  multiplayerPingMs = null,
  onCycleCamera,
  onCycleHeadlights,
  onToggleAutoGear,
  onToggleMute,
  onTogglePause,
  onOpenWeather,
  onOpenSettings,
  onOpenGarage,
  onRepairCar,
  onRestart,
  onExit,
  onRequestTiltPermission,
  onTouchControl,
}: RacingHudProps) {
  const [pressedMap, setPressedMap] = useState<Record<TouchAction, boolean>>(INITIAL_PRESSED);
  const [wheelAngleDeg, setWheelAngleDeg] = useState(0);
  const wheelPointerRef = useRef<number | null>(null);
  const wheelStartXRef = useRef<number>(0);
  const activePointersRef = useRef<Record<TouchAction, Set<number>>>(createEmptyPointerSets());
  const steeringModeRef = useRef(steeringMode);
  steeringModeRef.current = steeringMode;
  const onTouchControlRef = useRef(onTouchControl);
  onTouchControlRef.current = onTouchControl;

  const flushPointersToControls = useCallback(() => {
    const sets = activePointersRef.current;
    const nextPressed: Record<TouchAction, boolean> = {
      steerLeft: sets.steerLeft.size > 0,
      steerRight: sets.steerRight.size > 0,
      throttle: sets.throttle.size > 0,
      brake: sets.brake.size > 0,
      reverse: sets.reverse.size > 0,
      handbrake: sets.handbrake.size > 0,
      nos: sets.nos.size > 0,
      shiftUp: sets.shiftUp.size > 0,
      shiftDown: sets.shiftDown.size > 0,
      horn: sets.horn.size > 0,
    };
    setPressedMap(nextPressed);

    const patch: Partial<CarControls> = {
      throttle: nextPressed.throttle ? 1 : 0,
      brake: nextPressed.brake ? 1 : 0,
      reverse: nextPressed.reverse,
      handbrake: nextPressed.handbrake,
      nos: nextPressed.nos,
      shiftUp: nextPressed.shiftUp,
      shiftDown: nextPressed.shiftDown,
      horn: nextPressed.horn,
    };

    if (steeringModeRef.current === 'buttons') {
      patch.steer = (nextPressed.steerLeft ? 1 : 0) + (nextPressed.steerRight ? -1 : 0);
    }

    onTouchControlRef.current(patch);
  }, []);

  const bindPointer = useCallback(
    (action: TouchAction, pointerId: number) => {
      const set = activePointersRef.current[action];
      if (!set.has(pointerId)) {
        set.add(pointerId);
        flushPointersToControls();
      }
    },
    [flushPointersToControls]
  );

  const unbindPointer = useCallback(
    (action: TouchAction, pointerId: number) => {
      const set = activePointersRef.current[action];
      if (set.delete(pointerId)) {
        flushPointersToControls();
      }
    },
    [flushPointersToControls]
  );

  const releaseAllPointers = useCallback(() => {
    let hadAny = false;
    const sets = activePointersRef.current;
    (Object.keys(sets) as TouchAction[]).forEach((k) => {
      if (sets[k].size > 0) {
        sets[k].clear();
        hadAny = true;
      }
    });
    if (wheelPointerRef.current !== null) {
      wheelPointerRef.current = null;
      setWheelAngleDeg(0);
      onTouchControlRef.current({ steer: 0 });
    }
    if (hadAny) {
      flushPointersToControls();
    } else {
      setPressedMap(INITIAL_PRESSED);
    }
  }, [flushPointersToControls]);

  // Prevent stuck touch inputs on blur, tab switch, pause, toggle off, or lost pointer release anywhere on window
  useEffect(() => {
    const releasePointerIdEverywhere = (e: PointerEvent) => {
      const pid = e.pointerId;
      let changed = false;
      const sets = activePointersRef.current;
      (Object.keys(sets) as TouchAction[]).forEach((k) => {
        if (sets[k].delete(pid)) {
          changed = true;
        }
      });
      if (wheelPointerRef.current === pid) {
        wheelPointerRef.current = null;
        setWheelAngleDeg(0);
        onTouchControlRef.current({ steer: 0 });
      }
      if (changed) {
        flushPointersToControls();
      }
    };
    const onTouchEndOrCancel = (e: TouchEvent) => {
      // Safety net for mobile browsers/WebViews that occasionally drop pointerup on multi-touch release
      if (e.touches.length === 0) {
        releaseAllPointers();
      }
    };
    const onBlur = () => releaseAllPointers();
    const onVisibility = () => {
      if (document.hidden) releaseAllPointers();
    };
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    const onSelectStart = (e: Event) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    const onContextMenu = (e: Event) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    window.addEventListener('pointerup', releasePointerIdEverywhere, true);
    window.addEventListener('pointercancel', releasePointerIdEverywhere, true);
    window.addEventListener('touchend', onTouchEndOrCancel, true);
    window.addEventListener('touchcancel', onTouchEndOrCancel, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('selectstart', onSelectStart);
    document.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener('pointerup', releasePointerIdEverywhere, true);
      window.removeEventListener('pointercancel', releasePointerIdEverywhere, true);
      window.removeEventListener('touchend', onTouchEndOrCancel, true);
      window.removeEventListener('touchcancel', onTouchEndOrCancel, true);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('selectstart', onSelectStart);
      document.removeEventListener('contextmenu', onContextMenu);
      releaseAllPointers();
    };
  }, [flushPointersToControls, releaseAllPointers]);

  useEffect(() => {
    if (paused || !showMobileControls) {
      releaseAllPointers();
    }
  }, [paused, showMobileControls, releaseAllPointers]);

  const rawSpeedKmh = safeNum(telemetry.speedKmh, 0);
  const displaySpeed = Math.max(
    0,
    speedUnit === 'mph' ? Math.round(rawSpeedKmh * 0.621371) : Math.round(rawSpeedKmh)
  );
  const unitLabel = speedUnit === 'mph' ? 'MPH' : 'KM/H';

  const rpmRatio = Math.max(0, Math.min(1, safeNum(telemetry.rpm, 0) / Math.max(1, safeNum(telemetry.maxRpm, 8400))));
  const gearLabel =
    telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : String(safeNum(telemetry.gear, 1));
  const weatherLabel = WEATHER_PRESETS[weather.preset]?.label || 'Clear';
  const steerDeg = Math.max(-110, Math.min(110, safeNum(telemetry.steerAngle, 0) * 145));

  // Responsive circular touch button dimensions respecting Button Size
  const steerDim =
    buttonSize === 'sm'
      ? 'h-14 w-14'
      : buttonSize === 'lg'
        ? 'h-20 w-20 sm:h-24 sm:w-24'
        : 'h-16 w-16 sm:h-20 sm:w-20';
  const accelDim =
    buttonSize === 'sm'
      ? 'h-16 w-16'
      : buttonSize === 'lg'
        ? 'h-[5.5rem] w-[5.5rem] sm:h-24 sm:w-24'
        : 'h-[4.75rem] w-[4.75rem] sm:h-[5.5rem] sm:w-[5.5rem]';
  const brakeDim =
    buttonSize === 'sm'
      ? 'h-14 w-14'
      : buttonSize === 'lg'
        ? 'h-[4.75rem] w-[4.75rem] sm:h-20 sm:w-20'
        : 'h-16 w-16 sm:h-[4.5rem] sm:w-[4.5rem]';
  const auxDim =
    buttonSize === 'sm'
      ? 'h-12 w-12'
      : buttonSize === 'lg'
        ? 'h-16 w-16 sm:h-[4.5rem] sm:w-[4.5rem]'
        : 'h-14 w-14 sm:h-16 sm:w-16';

  const layoutPad =
    buttonPosition === 'wide'
      ? 'px-4 pb-3 sm:px-7 sm:pb-5'
      : buttonPosition === 'compact'
        ? 'px-2 pb-1.5 sm:px-3 sm:pb-2'
        : 'px-3 pb-2.5 sm:px-5 sm:pb-4';
  const btnGap =
    buttonPosition === 'wide' ? 'gap-3.5 sm:gap-5' : buttonPosition === 'compact' ? 'gap-2' : 'gap-2.5 sm:gap-3.5';

  const showModeObjective =
    telemetry.mode === 'highway_racing' ||
    telemetry.mode === 'drift_challenge' ||
    telemetry.mode === 'parking_challenge';

  const modeTitle =
    telemetry.mode === 'highway_racing'
      ? 'Highway Sprint'
      : telemetry.mode === 'drift_challenge'
        ? 'Drift Challenge'
        : telemetry.mode === 'parking_challenge'
          ? 'Parking Challenge'
          : telemetry.mode === 'free_drive'
            ? 'Free Drive'
            : telemetry.mode === 'time_trial'
              ? 'Time Trial'
              : 'Race';

  const objectiveProgress =
    telemetry.mode === 'highway_racing'
      ? `${telemetry.modeScore}m / ${telemetry.modeTarget}m`
      : telemetry.mode === 'drift_challenge'
        ? `${telemetry.modeScore.toLocaleString()} / ${telemetry.modeTarget.toLocaleString()} pts`
        : telemetry.mode === 'parking_challenge'
          ? `${telemetry.modeScore} / ${telemetry.modeTarget} bays`
          : '';

  // Curved tachometer arc segment calculation (0..8 from -155deg to -25deg on top arc)
  const segCount = 24;
  const activeSegs = Math.round(rpmRatio * segCount);

  const visibleBoard = leaderboard.slice(0, 6);
  const clampedBtnOpacity = Math.max(0.35, Math.min(1, buttonOpacity));

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex select-none flex-col justify-between overflow-hidden"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Impact flash vignette */}
      {telemetry.impactFlash > 0.05 && (
        <div
          className="pointer-events-none fixed inset-0 border-[10px] border-red-500/80 bg-red-600/15"
          style={{ opacity: Math.min(1, telemetry.impactFlash) }}
        />
      )}

      {/* Subtle glass crack overlay when heavily damaged */}
      {telemetry.damage > 40 && (
        <svg
          className="pointer-events-none fixed inset-0 h-full w-full"
          viewBox="0 0 1000 600"
          preserveAspectRatio="none"
          style={{ opacity: Math.min(0.55, (telemetry.damage - 35) / 110) }}
        >
          <path
            d="M 140 90 L 185 135 L 220 120 L 245 170 M 185 135 L 170 195 L 130 230 M 820 420 L 775 390 L 740 410"
            fill="none"
            stroke="rgba(255,255,255,0.65)"
            strokeWidth="1.6"
          />
        </svg>
      )}

      {/* First-Person Cockpit Dashboard Overlay */}
      {cameraMode === 'cockpit' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-end">
          <div className="fixed inset-y-0 left-0 w-4 bg-gradient-to-r from-black/90 to-transparent sm:w-8" />
          <div className="fixed inset-y-0 right-0 w-4 bg-gradient-to-l from-black/90 to-transparent sm:w-8" />
          <div className="relative mx-auto flex h-24 w-full max-w-4xl items-end justify-center pb-0 sm:h-36">
            <div className="hud-glass-blue absolute inset-x-0 bottom-0 h-16 rounded-t-[48px] sm:h-20" />
            <div className="relative z-10 mb-2 flex items-center gap-6 sm:gap-10">
              <div className="hud-glass-blue hidden rounded-lg px-4 py-1.5 text-center font-mono-tech sm:block">
                <div className="text-2xl font-bold leading-none text-white">{displaySpeed}</div>
                <div className="mt-0.5 text-[10px] text-sky-300">{unitLabel}</div>
              </div>
              <svg
                width="110"
                height="110"
                viewBox="0 0 140 140"
                className="-mb-6 transition-transform duration-75 sm:h-[124px] sm:w-[124px]"
                style={{ transform: `rotate(${-steerDeg}deg)` }}
              >
                <circle cx="70" cy="70" r="56" fill="none" stroke="#0f172a" strokeWidth="14" />
                <circle cx="70" cy="70" r="56" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
                <rect x="65" y="10" width="10" height="10" rx="2" fill="#fde047" />
                <path d="M 18 70 L 52 70 M 88 70 L 122 70 M 70 88 L 70 124" stroke="#1e293b" strokeWidth="10" strokeLinecap="round" />
                <circle cx="70" cy="70" r="20" fill="#020617" stroke="#38bdf8" strokeWidth="1.8" />
                <text x="70" y="75" textAnchor="middle" fill="#fde047" fontSize="14" fontWeight="bold" fontFamily="monospace">
                  {gearLabel}
                </text>
              </svg>
              <div className="hud-glass-blue hidden rounded-lg px-4 py-1.5 text-center font-mono-tech sm:block">
                <div className="text-lg font-bold leading-none text-sky-300">
                  {Math.round(telemetry.rpm)}
                </div>
                <div className="mt-0.5 text-[10px] text-zinc-400">RPM</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main HUD Layer */}
      <div className={`safe-hud-insets relative z-20 flex h-full w-full flex-col justify-between pt-2 sm:pt-3 ${layoutPad}`}>
        {/* TOP HUD BAR: Left (Pause + POS/LAP + Minimap), Center (Curved RPM + Speed + Gear), Right (Nitro + TIME/BEST + Utility + Leaderboard) */}
        <div className="flex items-start justify-between gap-2">
          {/* LEFT COLUMN: Pause + POS/LAP + Track Minimap */}
          <div className="flex flex-col items-start gap-2">
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                onClick={onTogglePause}
                aria-label="Pause Race"
                className="hud-glass-blue flex h-9 w-9 items-center justify-center rounded-lg text-white sm:h-11 sm:w-11"
              >
                <Pause className="h-4 w-4 fill-white sm:h-5 sm:w-5" />
              </button>

              <div className="hud-glass-blue rounded-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5">
                {inOpenWorld ? (
                  <div className="flex flex-col leading-tight">
                    <span className="font-display text-xs font-bold tracking-wide text-yellow-300 sm:text-sm">
                      {modeTitle}
                    </span>
                    <span className="font-mono-tech text-[10px] text-white sm:text-xs">
                      {showModeObjective ? `${objectiveProgress} · ${Math.ceil(telemetry.modeTimerSec)}s` : track.name}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col leading-tight">
                    <div className="flex items-baseline gap-2">
                      <span className="font-display text-[11px] font-bold italic tracking-wider text-white sm:text-xs">
                        POS.
                      </span>
                      <span className="font-display text-base font-extrabold italic leading-none text-yellow-300 sm:text-lg">
                        {telemetry.position}/{telemetry.totalRacers}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-display text-[11px] font-bold italic tracking-wider text-white sm:text-xs">
                        LAP
                      </span>
                      <span className="font-display text-sm font-extrabold italic leading-none text-yellow-300 sm:text-base">
                        {telemetry.lap}/{telemetry.totalLaps}
                      </span>
                      {typeof telemetry.checkpoint === 'number' && typeof telemetry.totalCheckpoints === 'number' && (
                        <span className="font-mono-tech text-[9px] text-sky-300">
                          CP {Math.min(telemetry.totalCheckpoints, telemetry.checkpoint)}/{telemetry.totalCheckpoints}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {multiplayerPingMs !== null && multiplayerPingMs > 0 && (
                <div
                  className={`hud-glass-blue rounded-md px-1.5 py-1 font-mono-tech text-[9px] font-bold ${
                    multiplayerPingMs < 90
                      ? 'text-emerald-300'
                      : multiplayerPingMs < 180
                        ? 'text-amber-300'
                        : 'text-red-400'
                  }`}
                >
                  {multiplayerPingMs}ms
                </div>
              )}
            </div>

            {/* Transparent White-Outline Track Minimap (Green player dot, Red rival dots) */}
            <div className="hidden h-16 w-24 p-0.5 min-[440px]:block sm:h-24 sm:w-36">
              <svg viewBox="0 0 100 64" className="h-full w-full">
                {inOpenWorld ? (
                  <>
                    <rect x="8" y="8" width="84" height="48" fill="none" stroke="#ffffff" strokeWidth="3.5" rx="4" />
                    <line x1="8" y1="32" x2="92" y2="32" stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" />
                    <line x1="50" y1="8" x2="50" y2="56" stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" />
                  </>
                ) : (
                  <>
                    <path
                      d={track.svgPath}
                      fill="none"
                      stroke="rgba(15,23,42,0.75)"
                      strokeWidth="7.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={track.svgPath}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}
                {miniMapDots.map((d) => (
                  <circle
                    key={d.id}
                    cx={d.x}
                    cy={d.z}
                    r={d.isLocal ? 3.8 : 3.0}
                    fill={d.isLocal ? '#22c55e' : '#ef4444'}
                    stroke="#ffffff"
                    strokeWidth={0.9}
                  />
                ))}
              </svg>
            </div>
          </div>

          {/* CENTER: Curved Arc RPM Tachometer + Speedometer + GEAR Panel */}
          <div className="relative flex flex-col items-center">
            <div className="relative h-[4.6rem] w-48 sm:h-[6.2rem] sm:w-72">
              <svg viewBox="0 0 280 105" className="h-full w-full overflow-visible">
                {/* Dark curved gauge canopy with crisp glowing cyan rim */}
                <defs>
                  <linearGradient id="speedoArcGlow" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#0ea5e9" />
                    <stop offset="48%" stopColor="#38bdf8" />
                    <stop offset="72%" stopColor="#e0f2fe" />
                    <stop offset="86%" stopColor="#f59e0b" />
                    <stop offset="100%" stopColor="#ef4444" />
                  </linearGradient>
                </defs>
                <path
                  d="M 12 96 A 132 114 0 0 1 268 96 L 244 102 L 36 102 Z"
                  fill="rgba(4, 12, 28, 0.82)"
                  stroke="url(#speedoArcGlow)"
                  strokeWidth="2.8"
                />
                {/* Outer thin cyan rim accent */}
                <path
                  d="M 22 92 A 122 105 0 0 1 258 92"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.35)"
                  strokeWidth="1.2"
                />
                {/* RPM Segmented Tick Bars along outer arc */}
                {Array.from({ length: segCount }).map((_, idx) => {
                  const t = idx / (segCount - 1);
                  const ang = Math.PI + (0.14 + t * (Math.PI - 0.28)); // left to right across top arc
                  const r1 = 96;
                  const r2 = 109;
                  const cx = 140;
                  const cy = 104;
                  const x1 = cx + Math.cos(ang) * r1;
                  const y1 = cy + Math.sin(ang) * r1 * 0.88;
                  const x2 = cx + Math.cos(ang) * r2;
                  const y2 = cy + Math.sin(ang) * r2 * 0.88;
                  const lit = idx < activeSegs;
                  const color =
                    idx >= 19 ? '#ef4444' : idx >= 15 ? '#f97316' : idx >= 12 ? '#e0f2fe' : '#38bdf8';
                  return (
                    <line
                      key={idx}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={lit ? color : 'rgba(148,163,184,0.28)'}
                      strokeWidth="5.4"
                      strokeLinecap="butt"
                    />
                  );
                })}
                {/* Numeric RPM labels 0..8 */}
                {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
                  const t = n / 8;
                  const ang = Math.PI + (0.14 + t * (Math.PI - 0.28));
                  const rText = 82;
                  const tx = 140 + Math.cos(ang) * rText;
                  const ty = 104 + Math.sin(ang) * rText * 0.86;
                  return (
                    <text
                      key={n}
                      x={tx}
                      y={ty}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={n >= 7 ? '#fca5a5' : '#e2e8f0'}
                      fontSize="9.5"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {n}
                    </text>
                  );
                })}
              </svg>

              {/* Center Digital Speed + Right-wing GEAR display */}
              <div className="pointer-events-none absolute inset-x-0 bottom-1.5 flex items-end justify-center gap-3 sm:bottom-2 sm:gap-5">
                <div className="text-center leading-none">
                  <div className="font-display text-2xl font-extrabold italic tracking-tight text-white tabular-nums sm:text-4xl">
                    {displaySpeed}
                  </div>
                  <div className="mt-0.5 font-display text-[9px] font-bold tracking-widest text-zinc-200 sm:text-[11px]">
                    {unitLabel}
                  </div>
                </div>

                <div className="flex flex-col items-center rounded border border-sky-400/50 bg-slate-950/80 px-2 py-0.5 leading-none sm:px-2.5 sm:py-1">
                  <span className="font-display text-[8px] font-bold tracking-wider text-zinc-300 sm:text-[9px]">
                    GEAR
                  </span>
                  <span className="font-display text-lg font-extrabold italic text-yellow-300 sm:text-2xl">
                    {gearLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Nitro Bar + TIME/BEST + Utility Toggles + Live Leaderboard */}
          <div className="flex flex-col items-end gap-1.5 sm:gap-2">
            {/* Row 1: NITRO Bar + TIME/BEST Card */}
            <div className="flex items-start gap-2">
              <div className="hidden items-center gap-1.5 pt-0.5 min-[480px]:flex">
                <NitroBottleIcon className="h-6 w-6 -rotate-12 sm:h-7 sm:w-7" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-display text-[10px] font-extrabold italic tracking-wider text-white sm:text-[11px]">
                    NITRO
                  </span>
                  <div className="hud-glass-blue h-3.5 w-20 overflow-hidden rounded-full p-0.5 sm:h-4 sm:w-28">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-300 to-white"
                      style={{ width: `${Math.max(0, Math.min(100, telemetry.nos))}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="hud-glass-blue rounded-lg px-2.5 py-1 text-right sm:px-3.5 sm:py-1.5">
                <div className="font-display text-[9px] font-bold italic tracking-wider text-zinc-300 sm:text-[10px]">
                  TIME
                </div>
                <div className="font-display text-sm font-extrabold italic leading-none text-white tabular-nums sm:text-lg">
                  {formatRaceTime(telemetry.lapTimeMs)}
                </div>
                <div className="mt-0.5 flex items-baseline justify-end gap-1.5 border-t border-sky-400/30 pt-0.5">
                  <span className="font-display text-[9px] font-bold italic text-yellow-300 sm:text-[10px]">
                    BEST
                  </span>
                  <span className="font-mono-tech text-[10px] font-bold text-yellow-300 sm:text-xs">
                    {formatRaceTime(telemetry.bestLapMs)}
                  </span>
                </div>
              </div>
            </div>

            {/* Compact Simulator Quick Toggle Row */}
            <div className="pointer-events-auto flex items-center gap-1">
              <button
                onClick={onCycleHeadlights}
                title={`Headlights: ${headlightOverride.toUpperCase()}`}
                className={`hud-glass-blue flex h-7 items-center gap-1 rounded-md px-1.5 font-mono-tech text-[9px] font-bold uppercase ${
                  telemetry.headlightsOn ? 'text-yellow-300' : 'text-zinc-300'
                }`}
              >
                <Lightbulb className="h-3 w-3" />
                <span className="hidden md:inline">{headlightOverride}</span>
              </button>
              <button
                onClick={onToggleAutoGear}
                title="Toggle Auto/Manual Transmission"
                className="hud-glass-blue h-7 rounded-md px-1.5 font-mono-tech text-[10px] font-bold text-sky-300"
              >
                {autoGear ? 'AT' : 'MT'}
              </button>
              {allowWeatherChange && (
                <button
                  onClick={onOpenWeather}
                  title={`Weather: ${weatherLabel}`}
                  className="hud-glass-blue hidden h-7 items-center gap-1 rounded-md px-2 text-[10px] text-zinc-200 md:flex"
                >
                  <CloudRain className="h-3 w-3 text-sky-300" />
                  <span>{weatherLabel}</span>
                </button>
              )}
              <button
                onClick={onCycleCamera}
                title="Switch Camera (C)"
                className="hud-glass-blue flex h-7 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-sky-200 sm:px-2"
              >
                <Camera className="h-3 w-3" />
                <span className="hidden sm:inline">{CAMERA_LABELS[cameraMode] ?? cameraMode}</span>
              </button>
              <button
                onClick={onToggleMute}
                aria-label="Toggle Mute"
                className="hud-glass-blue flex h-7 w-7 items-center justify-center rounded-md text-zinc-200"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            </div>

            {/* Sleek Transparent Ranked Leaderboard (Top 6) */}
            {!inOpenWorld && visibleBoard.length > 0 && (
              <div className="hidden w-36 flex-col gap-0.5 rounded-lg border-r-2 border-sky-400/70 bg-gradient-to-l from-slate-950/88 via-slate-950/68 to-slate-950/20 px-2.5 py-1.5 min-[520px]:flex sm:w-44">
                {visibleBoard.map((row, idx) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between gap-2 text-[10px] leading-tight sm:text-xs ${
                      row.isLocal
                        ? 'font-display font-extrabold italic text-yellow-300'
                        : 'font-display font-semibold italic text-white/95'
                    }`}
                  >
                    <span className="w-3 text-right opacity-90">{idx + 1}</span>
                    <span className="flex-1 truncate text-left">{row.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* CENTER ALERTS / COUNTDOWN / PAUSE MENU */}
        <div className="flex min-h-0 flex-col items-center justify-center gap-1.5">
          {countdown !== null && countdown > 0 && (
            <div className="font-display text-7xl font-bold text-yellow-300 sm:text-8xl">
              {countdown}
            </div>
          )}
          {goBanner && (
            <div className="font-display text-6xl font-bold tracking-wider text-sky-300 sm:text-7xl">
              GO!
            </div>
          )}
          {eventBanner && !paused && (
            <div className="rounded-lg border border-amber-400/70 bg-slate-950/92 px-4 py-1.5 font-display text-xs font-bold tracking-wide text-amber-300 shadow-lg sm:text-sm">
              {eventBanner}
            </div>
          )}
          {telemetry.zoneAlert && !paused && (
            <div className="rounded-lg border border-emerald-400/50 bg-black/92 px-4 py-1 text-xs font-semibold text-emerald-300">
              {telemetry.zoneAlert}
            </div>
          )}
          {telemetry.parkingAligned && !paused && (
            <div className="hud-glass-blue rounded-lg px-4 py-1 font-mono-tech text-xs font-semibold text-yellow-300">
              Hold Position · Parking {telemetry.parkingPct}%
            </div>
          )}
          {telemetry.wrongWay && !telemetry.raceFinished && !inOpenWorld && countdown === null && !paused && (
            <div className="rounded-lg border border-red-500/75 bg-slate-950/90 px-4 py-1 font-display text-base font-bold text-red-400 sm:text-lg">
              Wrong Direction · Press R
            </div>
          )}

          {/* Real Pause Menu Overlay */}
          {paused && (
            <div className="pointer-events-auto track-scroll max-h-[calc(100dvh-2.5rem)] w-full max-w-xs overflow-y-auto rounded-2xl border border-sky-400/45 bg-slate-950/96 p-4 shadow-2xl sm:p-5">
              <h3 className="font-display text-center text-xl font-bold tracking-wider text-sky-300 sm:text-2xl">
                PAUSED
              </h3>
              <div className="mt-3 flex flex-col gap-1.5 sm:mt-4 sm:gap-2">
                <button
                  onClick={onTogglePause}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-cyan-400 py-2 text-sm font-bold text-slate-950 hover:opacity-95 sm:py-2.5"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Resume
                </button>
                <button
                  onClick={onRestart}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-900 py-1.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800 sm:py-2"
                >
                  <RotateCcw className="h-4 w-4" />
                  Restart
                </button>
                <button
                  onClick={onCycleCamera}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-900 py-1.5 text-sm font-medium text-sky-200 hover:bg-zinc-800 sm:py-2"
                >
                  <Camera className="h-4 w-4" />
                  Camera: {CAMERA_LABELS[cameraMode] ?? cameraMode}
                </button>
                <button
                  onClick={onOpenSettings}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-900 py-1.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800 sm:py-2"
                >
                  <Settings className="h-4 w-4" />
                  Settings & Controls
                </button>
                <button
                  onClick={onRepairCar}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/35 bg-zinc-900 py-1.5 text-sm font-medium text-emerald-300 hover:bg-zinc-800 sm:py-2"
                >
                  <Wrench className="h-4 w-4" />
                  Repair Vehicle
                </button>
                <button
                  onClick={onOpenGarage}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-sky-400/35 bg-zinc-900 py-1.5 text-sm font-medium text-sky-300 hover:bg-zinc-800 sm:py-2"
                >
                  <CarFront className="h-4 w-4" />
                  Return to Garage
                </button>
                <button
                  onClick={onExit}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-zinc-900 py-1.5 text-sm font-medium text-zinc-400 hover:text-white sm:py-2"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Main Menu
                </button>
              </div>
              {/* Optional pause-only banner (strictly hidden during active gameplay & countdown) */}
              <AdSlot placement="pause_banner" compact className="mt-3" />
            </div>
          )}
        </div>

        {/* BOTTOM TOUCH CONTROLS (Left: < > Circular Steering | Right: Nitro + Handbrake above Brake + Accelerator) */}
        <div className="flex items-end justify-between gap-2">
          {/* Bottom-Left Steering */}
          <div
            className={`pointer-events-auto flex items-end ${btnGap}`}
            style={{ opacity: showMobileControls ? clampedBtnOpacity : 1, contain: 'layout style paint' }}
          >
            {showMobileControls ? (
              steeringMode === 'tilt' ? (
                <div className="hud-glass-blue flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-sky-200">
                  <Smartphone className="h-4 w-4 text-sky-400" />
                  <div className="leading-tight">
                    <div className="font-display text-[11px] font-bold tracking-wider">TILT STEER</div>
                    <div className="font-mono-tech text-[10px] text-zinc-400">
                      {Math.round((safeNum(telemetry.steerAngle, 0) * 180) / Math.PI)}°
                    </div>
                  </div>
                  {tiltNeedsPermission && onRequestTiltPermission && (
                    <button
                      onClick={onRequestTiltPermission}
                      className="rounded-md bg-sky-400 px-2 py-1 text-[10px] font-bold text-slate-950"
                    >
                      Enable
                    </button>
                  )}
                </div>
              ) : steeringMode === 'wheel' ? (
                <div
                  role="slider"
                  aria-label="Touch Steering Wheel"
                  aria-valuemin={-100}
                  aria-valuemax={100}
                  aria-valuenow={Math.round((wheelAngleDeg / 110) * 100)}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    wheelPointerRef.current = e.pointerId;
                    wheelStartXRef.current = e.clientX;
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                  onPointerMove={(e) => {
                    if (wheelPointerRef.current !== e.pointerId) return;
                    const dx = e.clientX - wheelStartXRef.current;
                    const norm = Math.max(-1, Math.min(1, -dx / 54));
                    setWheelAngleDeg(-norm * 108);
                    onTouchControlRef.current({ steer: norm });
                  }}
                  onPointerUp={(e) => {
                    if (wheelPointerRef.current === e.pointerId) {
                      wheelPointerRef.current = null;
                      setWheelAngleDeg(0);
                      onTouchControlRef.current({ steer: 0 });
                    }
                  }}
                  onPointerCancel={(e) => {
                    if (wheelPointerRef.current === e.pointerId) {
                      wheelPointerRef.current = null;
                      setWheelAngleDeg(0);
                      onTouchControlRef.current({ steer: 0 });
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (wheelPointerRef.current === e.pointerId && e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
                      wheelPointerRef.current = null;
                      setWheelAngleDeg(0);
                      onTouchControlRef.current({ steer: 0 });
                    }
                  }}
                  onLostPointerCapture={(e) => {
                    if (wheelPointerRef.current === e.pointerId) {
                      wheelPointerRef.current = null;
                      setWheelAngleDeg(0);
                      onTouchControlRef.current({ steer: 0 });
                    }
                  }}
                  className="touch-drive-btn flex h-28 w-28 items-center justify-center rounded-full border-2 border-sky-400/80 bg-slate-950/60 shadow-lg sm:h-32 sm:w-32"
                >
                  <svg
                    viewBox="0 0 120 120"
                    className="pointer-events-none h-24 w-24 sm:h-28 sm:w-28"
                    style={{ transform: `rotate(${wheelAngleDeg}deg)` }}
                  >
                    <circle cx="60" cy="60" r="46" fill="none" stroke="#1e293b" strokeWidth="14" />
                    <circle cx="60" cy="60" r="46" fill="none" stroke="#38bdf8" strokeWidth="2.2" />
                    <rect x="55" y="9" width="10" height="10" rx="2" fill="#fde047" />
                    <path d="M 16 60 L 44 60 M 76 60 L 104 60 M 60 76 L 60 104" stroke="#334155" strokeWidth="9" strokeLinecap="round" />
                    <circle cx="60" cy="60" r="16" fill="#020617" stroke="#38bdf8" strokeWidth="2" />
                    <text x="60" y="64" textAnchor="middle" fill="#fde047" fontSize="11" fontWeight="bold" fontFamily="monospace">
                      DR
                    </text>
                  </svg>
                </div>
              ) : (
                <>
                  <MultiTouchButton
                    action="steerLeft"
                    pressed={pressedMap.steerLeft}
                    onBindPointer={bindPointer}
                    onUnbindPointer={unbindPointer}
                    className={`flex ${steerDim} items-center justify-center rounded-full border-2 ${
                      pressedMap.steerLeft
                        ? 'border-cyan-200 text-white'
                        : 'border-sky-400/90 text-white'
                    }`}
                    label={
                      <svg viewBox="0 0 36 36" fill="none" className="h-7 w-7 sm:h-9 sm:w-9">
                        <path d="M23 7L12 18L23 29" stroke="#ffffff" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                  />
                  <MultiTouchButton
                    action="steerRight"
                    pressed={pressedMap.steerRight}
                    onBindPointer={bindPointer}
                    onUnbindPointer={unbindPointer}
                    className={`flex ${steerDim} items-center justify-center rounded-full border-2 ${
                      pressedMap.steerRight
                        ? 'border-cyan-200 text-white'
                        : 'border-sky-400/90 text-white'
                    }`}
                    label={
                      <svg viewBox="0 0 36 36" fill="none" className="h-7 w-7 sm:h-9 sm:w-9">
                        <path d="M13 7L24 18L13 29" stroke="#ffffff" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                  />
                </>
              )
            ) : (
              <div className="w-1" />
            )}
          </div>

          <div className="w-1" />

          {/* Bottom-Right & Mid-Right Circular Control Cluster */}
          {showMobileControls ? (
            <div
              className="pointer-events-auto flex flex-col items-end gap-2 sm:gap-2.5"
              style={{ opacity: clampedBtnOpacity, contain: 'layout style paint' }}
            >
              {/* Mid-Right Row: Optional Manual Gear + Circular NITRO + Circular HANDBRAKE */}
              <div className={`flex items-center ${btnGap}`}>
                {!autoGear && (
                  <>
                    <MultiTouchButton
                      action="shiftDown"
                      pressed={pressedMap.shiftDown}
                      label={<ChevronDown className="h-4 w-4" />}
                      onBindPointer={bindPointer}
                      onUnbindPointer={unbindPointer}
                      className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-sky-400/80 bg-slate-950/75 text-white"
                    />
                    <MultiTouchButton
                      action="shiftUp"
                      pressed={pressedMap.shiftUp}
                      label={<ChevronUp className="h-4 w-4" />}
                      onBindPointer={bindPointer}
                      onUnbindPointer={unbindPointer}
                      className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-sky-400/80 bg-slate-950/75 text-white"
                    />
                  </>
                )}
                {(() => {
                  const nosPct = Math.max(0, Math.min(100, Math.round(telemetry.nos ?? 0)));
                  const nosDepleted = nosPct <= 1;
                  const nosFiring = Boolean(telemetry.nosActive || (pressedMap.nos && !nosDepleted));
                  const ringCirc = 2 * Math.PI * 26;
                  const ringOffset = ringCirc * (1 - nosPct / 100);
                  return (
                    <MultiTouchButton
                      action="nos"
                      pressed={pressedMap.nos}
                      onBindPointer={bindPointer}
                      onUnbindPointer={unbindPointer}
                      className={`relative flex ${auxDim} items-center justify-center rounded-full border-2 ${
                        nosDepleted
                          ? 'border-slate-600/70 bg-slate-950/60 text-slate-500 opacity-55'
                          : nosFiring
                            ? 'border-cyan-100 bg-cyan-500/35 text-white shadow-[0_0_20px_rgba(34,211,238,0.85)]'
                            : 'border-sky-400/95 bg-slate-950/70 text-sky-200 shadow-[0_0_10px_rgba(56,189,248,0.3)]'
                      }`}
                      label={
                        <div className="relative flex h-full w-full flex-col items-center justify-center">
                          <svg
                            viewBox="0 0 60 60"
                            className="pointer-events-none absolute -inset-1 h-[calc(100%+8px)] w-[calc(100%+8px)] -rotate-90"
                          >
                            <circle
                              cx="30"
                              cy="30"
                              r="26"
                              fill="none"
                              stroke="rgba(15,23,42,0.7)"
                              strokeWidth="3.2"
                            />
                            <circle
                              cx="30"
                              cy="30"
                              r="26"
                              fill="none"
                              stroke={nosFiring ? '#a5f3fc' : nosDepleted ? '#475569' : '#38bdf8'}
                              strokeWidth="3.2"
                              strokeLinecap="round"
                              strokeDasharray={ringCirc}
                              strokeDashoffset={ringOffset}
                            />
                          </svg>
                          <NitroBottleIcon
                            className={`h-5 w-5 -rotate-12 sm:h-6 sm:w-6 ${
                              nosDepleted ? 'opacity-40 grayscale' : ''
                            }`}
                          />
                          <span className="font-mono-tech text-[8px] font-bold leading-none text-cyan-100">
                            {nosDepleted ? 'EMPTY' : `${nosPct}%`}
                          </span>
                        </div>
                      }
                    />
                  );
                })()}
                <MultiTouchButton
                  action="handbrake"
                  pressed={pressedMap.handbrake}
                  onBindPointer={bindPointer}
                  onUnbindPointer={unbindPointer}
                  className={`flex ${auxDim} flex-col items-center justify-center rounded-full border-2 ${
                    pressedMap.handbrake
                      ? 'border-cyan-200 text-white'
                      : 'border-sky-400/90 text-white'
                  }`}
                  label={
                    <div className="flex flex-col items-center justify-center leading-none">
                      <HandbrakeCircleIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                      <span className="mt-0.5 whitespace-nowrap font-display text-[6px] font-bold tracking-tight text-white sm:text-[7.5px]">
                        HANDBRAKE
                      </span>
                    </div>
                  }
                />
              </div>

              {/* Bottom-Right Row: REV + Circular BRAKE + Larger Circular ACCELERATOR */}
              <div className={`flex items-end ${btnGap}`}>
                <MultiTouchButton
                  action="reverse"
                  pressed={pressedMap.reverse}
                  onBindPointer={bindPointer}
                  onUnbindPointer={unbindPointer}
                  className={`flex h-11 w-11 sm:h-12 sm:w-12 flex-col items-center justify-center rounded-full border-2 ${
                    pressedMap.reverse
                      ? 'border-amber-200 text-amber-200'
                      : 'border-sky-400/75 text-zinc-200'
                  }`}
                  label={
                    <span className="font-display text-[10px] font-extrabold tracking-wider sm:text-[11px]">
                      REV
                    </span>
                  }
                />
                <MultiTouchButton
                  action="brake"
                  pressed={pressedMap.brake}
                  onBindPointer={bindPointer}
                  onUnbindPointer={unbindPointer}
                  className={`flex ${brakeDim} flex-col items-center justify-center rounded-full border-2 ${
                    pressedMap.brake
                      ? 'border-cyan-200 text-white'
                      : 'border-sky-400/90 text-white'
                  }`}
                  label={
                    <div className="flex flex-col items-center justify-center leading-none">
                      <DiscBrakeIcon className="h-6 w-6 sm:h-8 sm:w-8" />
                      <span className="mt-0.5 whitespace-nowrap font-display text-[7.5px] font-bold tracking-wider text-white sm:text-[9px]">
                        BRAKE
                      </span>
                    </div>
                  }
                />
                <MultiTouchButton
                  action="throttle"
                  pressed={pressedMap.throttle}
                  onBindPointer={bindPointer}
                  onUnbindPointer={unbindPointer}
                  className={`flex ${accelDim} flex-col items-center justify-center rounded-full border-2 ${
                    pressedMap.throttle
                      ? 'border-cyan-200 text-white'
                      : 'border-sky-400/95 text-white'
                  }`}
                  label={
                    <div className="flex flex-col items-center justify-center leading-none">
                      <DoubleAccelChevronIcon className="h-7 w-7 sm:h-9 sm:w-9" />
                      <span className="mt-0.5 whitespace-nowrap font-display text-[6.5px] font-bold tracking-normal text-white sm:text-[8px]">
                        ACCELERATOR
                      </span>
                    </div>
                  }
                />
              </div>
            </div>
          ) : (
            <div className="w-1" />
          )}
        </div>
      </div>
    </div>
  );
});
