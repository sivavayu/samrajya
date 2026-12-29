import {
  AIController,
  GameSimulation,
  SIM_TICK_HZ,
  WireSnapshotDecoder,
  type ClientMessage,
  type GameCommand,
  type GameSnapshot,
  type LobbyRoomState,
  type MapGrid,
  type MatchConfig,
  type ServerMessage,
} from '@samrajya/shared';

const STORAGE_KEY = 'samrajya_session_v1';
const CUSTOM_SERVER_KEY = 'samrajya_custom_server_v1';
const FALLBACK_CLOUD_SERVER = 'https://samrajya-multiplayer.onrender.com';

export interface StoredSession {
  roomCode: string;
  sessionToken: string;
  playerName: string;
}

export interface ResolvedServerTarget {
  httpBase: string;
  wsUrl: string;
  displayHost: string;
  isExternalCloud: boolean;
  isCustom: boolean;
}

export interface NetCallbacks {
  onRoomJoined?: (roomCode: string, playerId: number, room: LobbyRoomState) => void;
  onRoomUpdated?: (room: LobbyRoomState) => void;
  onGameStarted?: (playerId: number, map: MapGrid, snapshot: GameSnapshot) => void;
  onSnapshot?: (snapshot: GameSnapshot) => void;
  onChat?: (senderName: string, senderColor: string, text: string, time: number) => void;
  onError?: (message: string) => void;
  onStatus?: (message: string | null) => void;
  onConnectionChange?: (connected: boolean, rttMs?: number) => void;
}

export function isStaticBrowserHost(hostname = window.location.hostname): boolean {
  return (
    hostname.endsWith('github.io') ||
    hostname.endsWith('pages.dev') ||
    hostname.endsWith('netlify.app') ||
    hostname.endsWith('vercel.app')
  );
}

export function isLocalOrLanHost(hostname = window.location.hostname): boolean {
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  if (/^192\.168\.\d+\.\d+$/.test(hostname)) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(hostname)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(hostname)) return true;
  return false;
}

export function normalizeServerUrls(rawInput: string): {
  httpBase: string;
  wsUrl: string;
  displayHost: string;
} {
  let clean = rawInput.trim().replace(/\/+$/, '');
  if (clean.endsWith('/ws')) clean = clean.slice(0, -3);
  if (!/^(https?|wss?):\/\//i.test(clean)) {
    const isLocal = clean.startsWith('localhost') || clean.startsWith('127.') || clean.startsWith('192.168.');
    clean = `${isLocal ? 'http' : 'https'}://${clean}`;
  }
  const httpBase = clean.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
  const wsBase = httpBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  const displayHost = httpBase.replace(/^https?:\/\//i, '');
  return { httpBase, wsUrl: `${wsBase}/ws`, displayHost };
}

export function loadSavedCustomServer(): string {
  try {
    return localStorage.getItem(CUSTOM_SERVER_KEY) || '';
  } catch {
    return '';
  }
}

export function saveCustomServer(url: string): void {
  try {
    const clean = url.trim();
    if (!clean) localStorage.removeItem(CUSTOM_SERVER_KEY);
    else localStorage.setItem(CUSTOM_SERVER_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function resolveMultiplayerTarget(overrideUrl?: string): ResolvedServerTarget {
  const params = new URLSearchParams(window.location.search);
  const queryServer = params.get('server')?.trim();
  const explicit = (overrideUrl ?? '').trim() || queryServer || loadSavedCustomServer();

  if (explicit) {
    const norm = normalizeServerUrls(explicit);
    return {
      ...norm,
      isExternalCloud: !isLocalOrLanHost(norm.displayHost.split(':')[0]),
      isCustom: true,
    };
  }

  if (isStaticBrowserHost()) {
    const configured = (import.meta.env.VITE_MP_SERVER_URL || FALLBACK_CLOUD_SERVER).trim();
    const norm = normalizeServerUrls(configured);
    return {
      ...norm,
      isExternalCloud: true,
      isCustom: false,
    };
  }

  const sameOrigin = normalizeServerUrls(window.location.origin);
  return {
    ...sameOrigin,
    isExternalCloud: !isLocalOrLanHost(window.location.hostname),
    isCustom: false,
  };
}

export async function checkServerHealth(
  httpBase: string,
  timeoutMs = 8000,
): Promise<{ ok: boolean; rooms?: number }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${httpBase}/api/health`, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; rooms?: number };
    return { ok: Boolean(data?.ok), rooms: data?.rooms ?? 0 };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY) || localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: StoredSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STORAGE_KEY);
    } else {
      const s = JSON.stringify(session);
      sessionStorage.setItem(STORAGE_KEY, s);
      localStorage.setItem(STORAGE_KEY, s);
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Dual-mode game transport:
 * 1. Online / LAN Multiplayer via WebSocket (`/ws`) with Render cold-start wake-up & session-token reconnects.
 * 2. Instant Local Solo Skirmish / Historical Scenario simulation at 20 Hz.
 */
export class GameClientNet {
  private ws: WebSocket | null = null;
  private localSim: GameSimulation | null = null;
  private localAI: AIController | null = null;
  private localPlayerId = 1;
  private localTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private connectRetryTimer: number | null = null;
  private intentionalClose = false;
  private session: StoredSession | null = null;
  private isLocalMode = false;
  private customServerOverride = '';
  private wireDecoder = new WireSnapshotDecoder();

  constructor(private callbacks: NetCallbacks) {}

  setCallbacks(callbacks: NetCallbacks): void {
    this.callbacks = callbacks;
  }

  setCustomServerOverride(url: string): void {
    this.customServerOverride = url.trim();
  }

  getIsLocalMode(): boolean {
    return this.isLocalMode;
  }

  getServerTarget(): ResolvedServerTarget {
    return resolveMultiplayerTarget(this.customServerOverride);
  }

  // === LOCAL OFFLINE SINGLEPLAYER / SCENARIO MODE ===
  startLocalMatch(config: MatchConfig, humanPlayerId = 1): void {
    this.disconnect();
    this.isLocalMode = true;
    this.localPlayerId = humanPlayerId;
    this.localSim = new GameSimulation(config);
    this.localAI = new AIController();

    const firstEvents = this.localSim.consumeEvents();
    const initialSnap = this.localSim.getSnapshot(humanPlayerId, firstEvents);
    this.callbacks.onGameStarted?.(humanPlayerId, this.localSim.map, initialSnap);

    this.localTimer = window.setInterval(() => {
      if (!this.localSim || !this.localAI) return;
      this.localAI.update(this.localSim);
      this.localSim.step();
      const evs = this.localSim.consumeEvents();
      if (this.localSim.tick % 2 === 0 || evs.length > 0 || this.localSim.winnerTeam !== null) {
        const snap = this.localSim.getSnapshot(this.localPlayerId, evs);
        this.callbacks.onSnapshot?.(snap);
      }
      if (this.localSim.winnerTeam !== null && this.localTimer !== null) {
        clearInterval(this.localTimer);
        this.localTimer = null;
      }
    }, Math.round(1000 / SIM_TICK_HZ));
  }

  // === MULTIPLAYER WEBSOCKET MODE (with Automatic Cloud Cold-Start Retries!) ===
  connectAndSend(msg: ClientMessage, playerName = 'Raja', attempt = 1): void {
    this.stopLocal();
    this.isLocalMode = false;
    this.intentionalClose = false;

    if (this.connectRetryTimer) {
      clearTimeout(this.connectRetryTimer);
      this.connectRetryTimer = null;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.callbacks.onStatus?.(null);
      this.sendWs(msg);
      return;
    }

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }

    const target = this.getServerTarget();
    const maxAttempts = target.isExternalCloud ? 10 : 2;
    let opened = false;
    let handledFailure = false;

    if (attempt === 1) {
      this.callbacks.onStatus?.(
        target.isExternalCloud
          ? `Connecting to ${target.displayHost}... (free cloud server may take ~30s on first visit)`
          : 'Connecting to multiplayer server...',
      );
    }

    const ws = new WebSocket(target.wsUrl);
    this.ws = ws;

    const scheduleRetryOrFail = () => {
      if (handledFailure || opened || this.intentionalClose) return;
      handledFailure = true;

      if (attempt < maxAttempts) {
        this.callbacks.onStatus?.(
          target.isExternalCloud
            ? `Waking up free multiplayer server (${target.displayHost})... attempt ${attempt + 1}/${maxAttempts}`
            : `Retrying multiplayer connection (${attempt + 1}/${maxAttempts})...`,
        );
        // Trigger HTTP health wake-up in parallel so Render spins up immediately
        void checkServerHealth(target.httpBase, 6000);
        this.connectRetryTimer = window.setTimeout(() => {
          this.connectAndSend(msg, playerName, attempt + 1);
        }, 3500);
      } else {
        this.callbacks.onStatus?.(null);
        this.callbacks.onError?.(
          target.isExternalCloud
            ? `Could not reach multiplayer server (${target.displayHost}). It may still be starting up, or you can set a custom server URL.`
            : 'Could not reach multiplayer server. Is the server running?',
        );
      }
    };

    ws.onopen = () => {
      opened = true;
      this.callbacks.onStatus?.(null);
      this.callbacks.onConnectionChange?.(true);
      this.sendWs(msg);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.sendWs({ type: 'ping', clientTime: Date.now() });
        }
      }, 5000);
    };

    ws.onmessage = (ev) => {
      try {
        const serverMsg = JSON.parse(ev.data as string) as ServerMessage;
        this.handleServerMessage(serverMsg, playerName);
      } catch {
        // ignore malformed frame
      }
    };

    ws.onerror = () => {
      if (!opened) scheduleRetryOrFail();
    };

    ws.onclose = () => {
      this.callbacks.onConnectionChange?.(false);
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (!opened) {
        scheduleRetryOrFail();
        return;
      }
      // Automatic reconnect using stored session token if dropped mid-game!
      if (!this.intentionalClose && this.session && !this.isLocalMode) {
        this.reconnectTimer = window.setTimeout(() => {
          if (this.session) {
            this.connectAndSend(
              {
                type: 'reconnect_room',
                roomCode: this.session.roomCode,
                sessionToken: this.session.sessionToken,
              },
              this.session.playerName,
            );
          }
        }, 2000);
      }
    };
  }

  private handleServerMessage(msg: ServerMessage, playerName: string): void {
    switch (msg.type) {
      case 'room_joined':
        this.session = {
          roomCode: msg.roomCode,
          sessionToken: msg.sessionToken,
          playerName,
        };
        saveStoredSession(this.session);
        this.callbacks.onStatus?.(null);
        this.callbacks.onRoomJoined?.(msg.roomCode, msg.playerId, msg.room);
        break;
      case 'room_updated':
        this.callbacks.onRoomUpdated?.(msg.room);
        break;
      case 'game_started':
        this.wireDecoder.reset();
        this.callbacks.onGameStarted?.(
          msg.playerId,
          msg.map,
          this.wireDecoder.seedFromFull(msg.snapshot),
        );
        break;
      case 'game_snapshot':
        this.callbacks.onSnapshot?.(this.wireDecoder.decode(msg.snapshot));
        break;
      case 'chat_message':
        this.callbacks.onChat?.(msg.senderName, msg.senderColor, msg.text, msg.time);
        break;
      case 'error':
        this.callbacks.onError?.(msg.message);
        break;
      case 'pong':
        this.callbacks.onConnectionChange?.(true, Date.now() - msg.clientTime);
        break;
    }
  }

  sendWs(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendCommand(command: GameCommand): void {
    if (this.isLocalMode && this.localSim) {
      this.localSim.applyCommand(this.localPlayerId, command);
    } else {
      this.sendWs({ type: 'game_command', command });
    }
  }

  stopLocal(): void {
    if (this.localTimer !== null) {
      clearInterval(this.localTimer);
      this.localTimer = null;
    }
    this.localSim = null;
    this.localAI = null;
  }

  disconnect(clearSession = false): void {
    this.intentionalClose = true;
    this.callbacks.onStatus?.(null);
    this.stopLocal();
    if (this.connectRetryTimer) {
      clearTimeout(this.connectRetryTimer);
      this.connectRetryTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.sendWs({ type: 'leave_room' });
      }
      this.ws.close();
      this.ws = null;
    }
    if (clearSession) {
      this.session = null;
      saveStoredSession(null);
    }
  }
}
