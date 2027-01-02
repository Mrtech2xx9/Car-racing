import {
  MultiplayerMode,
  MultiplayerRoomState,
  PublicRoomSummary,
  RemoteRacerState,
  TrackDefinition,
  WeatherSettings,
} from './types';

export interface MultiplayerRewardPayload {
  token: string;
  position: number;
  baseCoins: number;
  cleanBonus: number;
  championshipBonus: number;
  totalCoins: number;
  finishTimeMs: number;
  mode: MultiplayerMode;
}

export interface MultiplayerHandlers {
  onWelcome: (id: string) => void;
  onConnectionChange: (connected: boolean) => void;
  onRoomList: (rooms: PublicRoomSummary[]) => void;
  onRoomState: (room: MultiplayerRoomState) => void;
  onRoomLeft: () => void;
  onRoomError: (error: string) => void;
  onCountdown: (value: number) => void;
  onRaceGo: (startTime: number) => void;
  onRemotePlayerState: (state: RemoteRacerState) => void;
  onRemotePlayerLeft: (id: string) => void;
  onRewardGranted?: (reward: MultiplayerRewardPayload) => void;
  onPing?: (latencyMs: number) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private handlers: MultiplayerHandlers;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private intentionallyClosed = false;
  private lastJoinedRoomId: string | null = null;
  private lastProfile: { name: string; color: string; playerKey?: string } | null = null;

  constructor(handlers: MultiplayerHandlers) {
    this.handlers = handlers;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionallyClosed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.handlers.onConnectionChange(true);
        this.requestRooms();
        this.sendPing();
        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => this.sendPing(), 4000);
        // Attempt seamless rejoin if disconnected mid-session
        if (this.lastJoinedRoomId && this.lastProfile) {
          this.send({
            type: 'room:join',
            roomId: this.lastJoinedRoomId,
            name: this.lastProfile.name,
            color: this.lastProfile.color,
            playerKey: this.lastProfile.playerKey,
          });
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          switch (msg.type) {
            case 'welcome':
              this.handlers.onWelcome(String(msg.id));
              break;
            case 'pong': {
              const sentAt = Number(msg.t);
              if (Number.isFinite(sentAt) && sentAt > 0) {
                this.handlers.onPing?.(Math.max(1, Math.round(Date.now() - sentAt)));
              }
              break;
            }
            case 'rooms:list':
              this.handlers.onRoomList(Array.isArray(msg.rooms) ? (msg.rooms as PublicRoomSummary[]) : []);
              break;
            case 'room:state': {
              const r = msg.room as MultiplayerRoomState;
              this.lastJoinedRoomId = r?.roomId || null;
              this.handlers.onRoomState(r);
              break;
            }
            case 'room:left':
              this.lastJoinedRoomId = null;
              this.handlers.onRoomLeft();
              break;
            case 'room:error':
              this.handlers.onRoomError(String(msg.error || 'Room error.'));
              break;
            case 'race:countdown':
              this.handlers.onCountdown(Number(msg.value));
              break;
            case 'race:go':
              this.handlers.onRaceGo(Number(msg.startTime));
              break;
            case 'race:reward':
              if (msg.reward) {
                this.handlers.onRewardGranted?.(msg.reward as MultiplayerRewardPayload);
              }
              break;
            case 'player:state':
              this.handlers.onRemotePlayerState(msg.state as RemoteRacerState);
              break;
            case 'player:left':
              this.handlers.onRemotePlayerLeft(String(msg.id));
              break;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        this.handlers.onConnectionChange(false);
        this.ws = null;
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (!this.intentionallyClosed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 2500);
        }
      };

      ws.onerror = () => {
        this.handlers.onConnectionChange(false);
      };
    } catch {
      this.handlers.onConnectionChange(false);
    }
  }

  private send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public sendPing(): void {
    this.send({ type: 'ping', t: Date.now() });
  }

  public requestRooms(): void {
    this.send({ type: 'rooms:request' });
  }

  public createRoom(params: {
    name: string;
    color: string;
    playerKey?: string;
    roomName?: string;
    mode?: MultiplayerMode;
    isPrivate?: boolean;
    trackId: string;
    trackName: string;
    customTrack?: TrackDefinition | null;
    weather: WeatherSettings;
    laps: number;
  }): void {
    this.lastProfile = { name: params.name, color: params.color, playerKey: params.playerKey };
    this.send({ type: 'room:create', ...params });
  }

  public quickPlay(params: {
    name: string;
    color: string;
    playerKey?: string;
    mode?: MultiplayerMode;
    trackId: string;
    trackName: string;
    customTrack?: TrackDefinition | null;
    weather: WeatherSettings;
    laps: number;
  }): void {
    this.lastProfile = { name: params.name, color: params.color, playerKey: params.playerKey };
    this.send({ type: 'room:quickplay', ...params });
  }

  public joinRoom(roomId: string, name: string, color: string, playerKey?: string): void {
    this.lastProfile = { name, color, playerKey };
    this.lastJoinedRoomId = roomId.toUpperCase();
    this.send({ type: 'room:join', roomId, name, color, playerKey });
  }

  public leaveRoom(): void {
    this.lastJoinedRoomId = null;
    this.send({ type: 'room:leave' });
  }

  public updateProfile(name: string, color: string): void {
    this.send({ type: 'player:profile', name, color });
  }

  public updateRoomConfig(params: {
    trackId?: string;
    trackName?: string;
    customTrack?: TrackDefinition | null;
    weather?: WeatherSettings;
    laps?: number;
  }): void {
    this.send({ type: 'room:config', ...params });
  }

  public startRace(): void {
    this.send({ type: 'room:start' });
  }

  public resetToLobby(): void {
    this.send({ type: 'race:reset' });
  }

  public sendPlayerState(state: Record<string, unknown>): void {
    this.send({ type: 'player:state', state });
  }

  public disconnect(): void {
    this.intentionallyClosed = true;
    this.lastJoinedRoomId = null;
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
