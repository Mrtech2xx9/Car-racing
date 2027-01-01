import {
  MultiplayerRoomState,
  PublicRoomSummary,
  RemoteRacerState,
  TrackDefinition,
  WeatherSettings,
} from './types';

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
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private handlers: MultiplayerHandlers;
  private reconnectTimer: number | null = null;
  private intentionallyClosed = false;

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
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          switch (msg.type) {
            case 'welcome':
              this.handlers.onWelcome(String(msg.id));
              break;
            case 'rooms:list':
              this.handlers.onRoomList(Array.isArray(msg.rooms) ? (msg.rooms as PublicRoomSummary[]) : []);
              break;
            case 'room:state':
              this.handlers.onRoomState(msg.room as MultiplayerRoomState);
              break;
            case 'room:left':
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

  public requestRooms(): void {
    this.send({ type: 'rooms:request' });
  }

  public createRoom(params: {
    name: string;
    color: string;
    roomName?: string;
    trackId: string;
    trackName: string;
    customTrack?: TrackDefinition | null;
    weather: WeatherSettings;
    laps: number;
  }): void {
    this.send({ type: 'room:create', ...params });
  }

  public quickPlay(params: {
    name: string;
    color: string;
    trackId: string;
    trackName: string;
    customTrack?: TrackDefinition | null;
    weather: WeatherSettings;
    laps: number;
  }): void {
    this.send({ type: 'room:quickplay', ...params });
  }

  public joinRoom(roomId: string, name: string, color: string): void {
    this.send({ type: 'room:join', roomId, name, color });
  }

  public leaveRoom(): void {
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
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
