import { useEffect, useState } from 'react';
import { Check, Copy, Link2, Lock, LogOut, Play, RefreshCw, Trophy, Users, Wifi, Zap } from 'lucide-react';
import {
  CAR_PAINT_OPTIONS,
  MultiplayerLeaderboardEntry,
  MultiplayerMode,
  MultiplayerRoomState,
  PublicRoomSummary,
  TrackDefinition,
  WEATHER_PRESETS,
} from '../game/types';

const MP_MODES: Array<{ id: MultiplayerMode; label: string }> = [
  { id: 'quick_race', label: 'Quick Race' },
  { id: 'ranked_race', label: 'Ranked Race' },
  { id: 'private_room', label: 'Private Room' },
  { id: 'friends', label: 'Play With Friends' },
  { id: 'circuit', label: 'Circuit Race' },
  { id: 'sprint', label: 'Sprint Race' },
  { id: 'time_trial', label: 'Time Trial' },
  { id: 'championship', label: 'Championship' },
];

interface MultiplayerPanelProps {
  connected: boolean;
  latencyMs?: number | null;
  playerId: string | null;
  playerName: string;
  carColor: string;
  room: MultiplayerRoomState | null;
  publicRooms: PublicRoomSummary[];
  roomError: string | null;
  selectedTrack: TrackDefinition | null;
  onChangeName: (name: string) => void;
  onChangeColor: (hex: string) => void;
  onQuickPlay: (mode: MultiplayerMode) => void;
  onCreateRoom: (mode: MultiplayerMode, isPrivate: boolean) => void;
  onJoinRoom: (code: string) => void;
  onRefreshRooms: () => void;
  onLeaveRoom: () => void;
  onStartRace: () => void;
}

export function MultiplayerPanel({
  connected,
  latencyMs = null,
  playerId,
  playerName,
  carColor,
  room,
  publicRooms,
  roomError,
  selectedTrack,
  onChangeName,
  onChangeColor,
  onQuickPlay,
  onCreateRoom,
  onJoinRoom,
  onRefreshRooms,
  onLeaveRoom,
  onStartRace,
}: MultiplayerPanelProps) {
  const [joinCode, setJoinCode] = useState('');
  const [selectedMode, setSelectedMode] = useState<MultiplayerMode>('quick_race');
  const [isPrivate, setIsPrivate] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [board, setBoard] = useState<MultiplayerLeaderboardEntry[]>([]);

  useEffect(() => {
    fetch('/api/leaderboard')
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((data) => {
        if (Array.isArray(data?.entries)) setBoard(data.entries.slice(0, 5));
      })
      .catch(() => {});
  }, [room?.status]);

  const isHost = Boolean(room && playerId && room.hostId === playerId);

  const copyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const copyInviteLink = async () => {
    if (!room) return;
    try {
      const url = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(room.roomId)}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const openLobbyCount = publicRooms.filter((r) => r.status === 'lobby' && r.players < r.maxPlayers).length;
  const pingColor =
    latencyMs === null
      ? 'text-zinc-400'
      : latencyMs < 90
        ? 'text-emerald-400'
        : latencyMs < 180
          ? 'text-amber-300'
          : 'text-red-400';

  return (
    <div className="mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/12 bg-zinc-950/92 shadow-2xl">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
            Online Multiplayer
          </h2>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Real WebSocket racing for up to 8 real players. Never simulated with bots.
          </p>
        </div>
        <div className="flex items-center gap-3 font-mono-tech text-xs">
          <span className={`flex items-center gap-1 ${connected ? pingColor : 'text-red-400'}`}>
            <Wifi className="h-3.5 w-3.5" />
            {connected ? (latencyMs !== null ? `${latencyMs} ms` : 'Online') : 'Reconnecting...'}
          </span>
          <span className="text-zinc-300">
            {publicRooms.length} live {publicRooms.length === 1 ? 'lobby' : 'lobbies'}
          </span>
        </div>
      </div>

      <div className="track-scroll grid flex-1 grid-cols-1 gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-2">
        {/* Left: Driver Profile, 8 Modes & Matchmaking */}
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Driver Name
              </label>
              <input
                type="text"
                maxLength={20}
                value={playerName}
                onChange={(e) => onChangeName(e.target.value)}
                placeholder="Your racer name"
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Car Paint Color
              </label>
              <div className="grid grid-cols-8 gap-1 pt-1">
                {CAR_PAINT_OPTIONS.map((opt) => (
                  <button
                    key={opt.hex}
                    onClick={() => onChangeColor(opt.hex)}
                    title={opt.name}
                    className={`h-7 rounded-md border ${
                      carColor === opt.hex ? 'border-white scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: opt.hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {!room && (
            <>
              <div>
                <div className="mb-1.5 text-xs font-medium text-zinc-300">Multiplayer Mode</div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {MP_MODES.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setSelectedMode(m.id);
                        if (m.id === 'private_room') setIsPrivate(true);
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        selectedMode === m.id
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-zinc-900 text-zinc-400 hover:border-white/25'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between rounded-lg border border-white/10 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-amber-400" />
                  Private Room (Invite code / link only)
                </span>
                <input
                  type="checkbox"
                  checked={isPrivate || selectedMode === 'private_room'}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="accent-amber-400"
                />
              </label>

              <div className="flex flex-col gap-2.5 border-t border-white/10 pt-3">
                <button
                  onClick={() => onQuickPlay(selectedMode)}
                  disabled={!connected || !selectedTrack}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-45"
                >
                  <Zap className="h-4 w-4 fill-current" />
                  {openLobbyCount > 0 ? 'Quick Join Open Race' : 'Quick Play (Open Public Lobby)'}
                </button>

                <button
                  onClick={() => onCreateRoom(selectedMode, isPrivate || selectedMode === 'private_room')}
                  disabled={!connected || !selectedTrack}
                  className="w-full rounded-lg border border-white/15 bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-45"
                >
                  Create {isPrivate || selectedMode === 'private_room' ? 'Private' : 'Public'} Room ({selectedTrack?.name || 'Circuit'})
                </button>

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Room code (e.g. A7K9)"
                    className="flex-1 rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 font-mono-tech text-sm uppercase tracking-wider text-white placeholder:normal-case placeholder:tracking-normal placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    onClick={() => onJoinRoom(joinCode.trim())}
                    disabled={!connected || joinCode.trim().length < 2}
                    className="shrink-0 rounded-lg border border-white/15 bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-45"
                  >
                    Join
                  </button>
                </div>
                {roomError && <p className="text-xs text-red-400">{roomError}</p>}
              </div>

              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-[11px] font-mono-tech text-zinc-300">
                Server-Validated Rewards: 1st 6,000 · 2nd 4,500 · 3rd 3,500 · 4th 2,500 · 5th–8th 1,500 · Clean +500 · Champ Win +5,000
              </div>
            </>
          )}
        </div>

        {/* Right: Public Lobby Browser OR Active Room Members + Real Leaderboard */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-1 flex-col rounded-lg border border-white/10 bg-zinc-900/60 p-4">
            {!room ? (
              <div className="flex flex-1 flex-col">
                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Users className="h-4 w-4 text-red-400" />
                    Open Public Lobbies
                  </div>
                  <button
                    onClick={onRefreshRooms}
                    disabled={!connected}
                    className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 hover:text-white disabled:opacity-45"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Refresh
                  </button>
                </div>

                {publicRooms.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
                    <Users className="mb-2 h-7 w-7 text-zinc-600" />
                    <p className="text-sm font-medium text-zinc-300">No open lobbies right now</p>
                    <p className="mt-1 max-w-xs text-xs text-zinc-500">
                      Create a room or click Quick Play so real players can join you.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
                    {publicRooms.map((r) => {
                      const isFull = r.players >= r.maxPlayers;
                      const weatherName = WEATHER_PRESETS[r.weatherPreset as keyof typeof WEATHER_PRESETS]?.label || r.weatherPreset;
                      return (
                        <div
                          key={r.roomId}
                          className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-zinc-950/75 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs font-semibold text-white">
                              <span className="truncate">{r.roomName}</span>
                              <span className="font-mono-tech text-[10px] text-amber-300">#{r.roomId}</span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                              {r.trackName} · {r.mode?.replace('_', ' ') || 'race'} · {weatherName} · {r.laps}L
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono-tech text-xs text-zinc-300">{r.players}/{r.maxPlayers}</span>
                            <button
                              onClick={() => onJoinRoom(r.roomId)}
                              disabled={!connected || isFull}
                              className="rounded-md bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                            >
                              {isFull ? 'Full' : 'Join'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                      {room.isPrivate && <Lock className="h-3 w-3 text-amber-400" />}
                      {room.roomName || 'Race Lobby'} · {room.mode?.replace('_', ' ') || 'Race'}
                    </div>
                    <div className="font-mono-tech text-2xl font-bold tracking-widest text-white">
                      {room.roomId}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={copyCode}
                      className="flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Code'}
                    </button>
                    <button
                      onClick={copyInviteLink}
                      className="flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1.5 text-xs text-sky-300 hover:bg-sky-500/20"
                    >
                      {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Link2 className="h-3.5 w-3.5" />}
                      {copiedLink ? 'Link Copied' : 'Invite'}
                    </button>
                    <button
                      onClick={onLeaveRoom}
                      title="Leave room"
                      className="rounded-lg border border-white/12 bg-zinc-900 p-1.5 text-zinc-400 hover:text-red-300"
                    >
                      <LogOut className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 text-xs text-zinc-400">
                  Track: <span className="text-zinc-200">{room.trackName || selectedTrack?.name}</span> · {room.laps} laps
                </div>

                <div className="mt-3 flex flex-1 flex-col gap-1.5">
                  {room.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-md border border-white/8 bg-zinc-950/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: m.color }} />
                        <span className="font-medium text-white">
                          {m.name}{m.id === playerId ? ' (You)' : ''}
                        </span>
                      </div>
                      <span className="text-zinc-400">{m.isHost ? 'Host' : 'Racer'}</span>
                    </div>
                  ))}
                </div>

                {isHost ? (
                  <button
                    onClick={onStartRace}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500"
                  >
                    <Play className="h-4 w-4" />
                    Start Race
                  </button>
                ) : (
                  <div className="mt-3 rounded-lg border border-white/10 bg-zinc-950/70 px-3 py-2 text-center text-xs text-zinc-400">
                    Waiting for host to start the race countdown
                  </div>
                )}
              </div>
            )}
          </div>

          {board.length > 0 && (
            <div className="rounded-lg border border-white/10 bg-zinc-900/50 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 font-display text-[11px] font-bold uppercase text-amber-300">
                <Trophy className="h-3.5 w-3.5" /> Top Online Racers
              </div>
              <div className="space-y-1 font-mono-tech text-[11px]">
                {board.map((entry, idx) => (
                  <div key={entry.playerKey} className="flex items-center justify-between">
                    <span className="text-zinc-200">#{idx + 1} {entry.name}</span>
                    <span className="text-emerald-300">{entry.wins}W / {entry.races}R</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
