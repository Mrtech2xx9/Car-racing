import { useState } from 'react';
import { Check, Copy, LogOut, Play, RefreshCw, Users, Zap } from 'lucide-react';
import {
  CAR_PAINT_OPTIONS,
  MultiplayerRoomState,
  PublicRoomSummary,
  TrackDefinition,
  WEATHER_PRESETS,
} from '../game/types';

interface MultiplayerPanelProps {
  connected: boolean;
  playerId: string | null;
  playerName: string;
  carColor: string;
  room: MultiplayerRoomState | null;
  publicRooms: PublicRoomSummary[];
  roomError: string | null;
  selectedTrack: TrackDefinition | null;
  onChangeName: (name: string) => void;
  onChangeColor: (hex: string) => void;
  onQuickPlay: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onRefreshRooms: () => void;
  onLeaveRoom: () => void;
  onStartRace: () => void;
}

export function MultiplayerPanel({
  connected,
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
  const [copied, setCopied] = useState(false);

  const isHost = Boolean(room && playerId && room.hostId === playerId);

  const copyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors inside restricted iframes
    }
  };

  const openLobbyCount = publicRooms.filter((r) => r.status === 'lobby' && r.players < r.maxPlayers).length;

  return (
    <div className="mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/12 bg-zinc-950/92 shadow-2xl">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 px-6 py-5">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
            Online Multiplayer
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Jump into a live public lobby or create a room and share the code with friends (up to 8 racers).
          </p>
        </div>
        <div className="text-xs font-medium text-zinc-300">
          {connected ? `${publicRooms.length} live ${publicRooms.length === 1 ? 'lobby' : 'lobbies'}` : 'Connecting...'}
        </div>
      </div>

      <div className="track-scroll grid flex-1 grid-cols-1 gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-2">
        {/* Left: Driver Profile & Matchmaking Controls */}
        <div className="flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-200">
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
            <label className="mb-2 block text-sm font-medium text-zinc-200">
              Car Paint Color
            </label>
            <div className="grid grid-cols-4 gap-2">
              {CAR_PAINT_OPTIONS.map((opt) => (
                <button
                  key={opt.hex}
                  onClick={() => onChangeColor(opt.hex)}
                  title={opt.name}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                    carColor === opt.hex
                      ? 'border-white bg-zinc-800 text-white'
                      : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/20"
                    style={{ backgroundColor: opt.hex }}
                  />
                  <span className="truncate">{opt.name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </div>

          {!room && (
            <div className="mt-1 flex flex-col gap-3 border-t border-white/10 pt-4">
              <button
                onClick={onQuickPlay}
                disabled={!connected || !selectedTrack}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-45"
              >
                <Zap className="h-4 w-4 fill-current" />
                {openLobbyCount > 0 ? 'Quick Join Open Race' : 'Quick Play (Host Public Lobby)'}
              </button>

              <button
                onClick={onCreateRoom}
                disabled={!connected || !selectedTrack}
                className="w-full rounded-lg border border-white/15 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-45"
              >
                Create Custom Room ({selectedTrack ? selectedTrack.name : 'Select Circuit'})
              </button>

              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Enter room code (e.g. A7K9)"
                  className="flex-1 rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 font-mono-tech text-sm uppercase tracking-wider text-white placeholder:normal-case placeholder:tracking-normal placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
                />
                <button
                  onClick={() => onJoinRoom(joinCode.trim())}
                  disabled={!connected || joinCode.trim().length < 2}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-white/15 bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-45"
                >
                  Join Code
                </button>
              </div>
              {roomError && <p className="text-xs text-red-400">{roomError}</p>}
            </div>
          )}
        </div>

        {/* Right: Public Lobby Browser OR Active Room Members */}
        <div className="flex flex-col rounded-lg border border-white/10 bg-zinc-900/60 p-4">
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
                <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                  <Users className="mb-2.5 h-8 w-8 text-zinc-600" />
                  <p className="text-sm font-medium text-zinc-300">No open lobbies right now</p>
                  <p className="mt-1 max-w-xs text-xs text-zinc-500">
                    Hit Quick Play to open a public race lobby. Other players can see it here and join in one click.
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
                        className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-zinc-950/75 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-white">
                            <span className="truncate">{r.roomName}</span>
                            <span className="font-mono-tech text-[11px] font-normal text-zinc-400">
                              #{r.roomId}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-zinc-400">
                            {r.trackName} · {weatherName} · {r.laps} laps
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="font-mono-tech text-xs text-zinc-300">
                            {r.players}/{r.maxPlayers}
                          </span>
                          <button
                            onClick={() => onJoinRoom(r.roomId)}
                            disabled={!connected || isFull}
                            className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                          >
                            {isFull ? 'Full' : r.status === 'lobby' ? 'Join' : 'Enter'}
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
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <div className="text-xs text-zinc-400">
                    {room.roomName || 'Race Lobby'} · Share Code
                  </div>
                  <div className="font-mono-tech text-2xl font-bold tracking-widest text-white">
                    {room.roomId}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={copyCode}
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                  <button
                    onClick={onLeaveRoom}
                    title="Leave room"
                    className="rounded-lg border border-white/12 bg-zinc-900 p-1.5 text-zinc-400 hover:border-red-500/40 hover:text-red-300"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-3 text-xs text-zinc-400">
                Track:{' '}
                <span className="text-zinc-200">
                  {room.trackName || selectedTrack?.name || 'Circuit'}
                </span>{' '}
                · {WEATHER_PRESETS[room.weather.preset]?.label || 'Custom Weather'} · {room.laps}{' '}
                laps
              </div>

              <div className="mt-3 flex flex-1 flex-col gap-2">
                {room.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-md border border-white/8 bg-zinc-950/70 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 rounded-sm"
                        style={{ backgroundColor: m.color }}
                      />
                      <span className="font-medium text-white">
                        {m.name}
                        {m.id === playerId ? ' (You)' : ''}
                      </span>
                    </div>
                    <span className="text-xs text-zinc-400">
                      {m.isHost ? 'Host' : 'Racer'}
                    </span>
                  </div>
                ))}
              </div>

              {isHost ? (
                <button
                  onClick={onStartRace}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-500"
                >
                  <Play className="h-4 w-4" />
                  Start Multiplayer Race
                </button>
              ) : (
                <div className="mt-4 rounded-lg border border-white/10 bg-zinc-950/70 px-3 py-2.5 text-center text-xs text-zinc-400">
                  Waiting for host to start the race countdown
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
