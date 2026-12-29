import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  CIVILIZATION_LIST,
  PLAYER_COLORS,
  SCENARIOS,
  type ClientMessage,
  type LobbyRoomState,
  type LobbySlot,
  type MatchConfig,
  type ServerMessage,
} from '@samrajya/shared';
import { AuthoritativeGameLoop } from './gameLoop.js';

interface HumanConnection {
  ws: WebSocket | null;
  playerId: number;
  sessionToken: string;
  disconnectTimer?: NodeJS.Timeout;
}

interface RoomInstance {
  state: LobbyRoomState;
  humans: Map<number, HumanConnection>; // playerId -> HumanConnection
  loop: AuthoritativeGameLoop | null;
  lastActivityAt: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export class RoomManager {
  private rooms = new Map<string, RoomInstance>();
  private socketMembership = new Map<WebSocket, { roomCode: string; playerId: number }>();
  private cleanupInterval: NodeJS.Timeout;

  constructor(
    private readonly lanAddresses: string[],
    private readonly serverPort: number,
  ) {
    this.cleanupInterval = setInterval(() => this.cleanupStaleRooms(), 60_000);
  }

  dispose(): void {
    clearInterval(this.cleanupInterval);
    for (const room of this.rooms.values()) {
      room.loop?.stop();
      for (const h of room.humans.values()) {
        if (h.disconnectTimer) clearTimeout(h.disconnectTimer);
      }
    }
    this.rooms.clear();
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'ping':
        this.send(ws, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
        return;
      case 'create_room':
        this.createRoom(ws, msg.playerName, msg.sessionToken);
        return;
      case 'join_room':
        this.joinRoom(ws, msg.roomCode, msg.playerName, msg.sessionToken);
        return;
      case 'reconnect_room':
        this.reconnectRoom(ws, msg.roomCode, msg.sessionToken);
        return;
      case 'leave_room':
        this.handleDisconnect(ws, true);
        return;
    }

    const member = this.socketMembership.get(ws);
    if (!member) {
      this.send(ws, { type: 'error', message: 'Not currently inside a room.' });
      return;
    }
    const room = this.rooms.get(member.roomCode);
    if (!room) return;
    room.lastActivityAt = Date.now();

    switch (msg.type) {
      case 'update_room_settings':
        this.updateRoomSettings(room, member.playerId, msg);
        break;
      case 'update_slot':
        this.updateSlot(room, member.playerId, msg);
        break;
      case 'start_game':
        this.startGame(room, member.playerId);
        break;
      case 'game_command':
        if (room.loop && room.state.status === 'playing') {
          room.loop.submitCommand(member.playerId, msg.command);
        }
        break;
      case 'chat': {
        const slot = room.state.slots.find((s) => s.playerId === member.playerId);
        if (!slot || !msg.text.trim()) break;
        this.broadcast(room, {
          type: 'chat_message',
          senderName: slot.name,
          senderColor: slot.color,
          text: msg.text.trim().slice(0, 200),
          time: Date.now(),
        });
        break;
      }
    }
  }

  handleDisconnect(ws: WebSocket, explicitLeave = false): void {
    const member = this.socketMembership.get(ws);
    if (!member) return;
    this.socketMembership.delete(ws);

    const room = this.rooms.get(member.roomCode);
    if (!room) return;
    const human = room.humans.get(member.playerId);
    if (!human) return;
    if (human.ws === ws) human.ws = null;

    const slot = room.state.slots.find((s) => s.playerId === member.playerId);

    if (room.state.status === 'lobby' || explicitLeave) {
      if (room.state.status === 'lobby') {
        room.humans.delete(member.playerId);
        if (slot) {
          slot.occupied = false;
          slot.connected = false;
          slot.isHost = false;
          slot.ready = false;
          slot.name = `Open Slot ${slot.slotId + 1}`;
        }
        // Transfer host if host left
        if (room.state.hostPlayerId === member.playerId) {
          const nextHuman = Array.from(room.humans.values())[0];
          if (nextHuman) {
            room.state.hostPlayerId = nextHuman.playerId;
            const nextSlot = room.state.slots.find((s) => s.playerId === nextHuman.playerId);
            if (nextSlot) nextSlot.isHost = true;
          } else {
            this.destroyRoom(room.state.roomCode);
            return;
          }
        }
        this.broadcast(room, { type: 'room_updated', room: room.state });
      } else if (room.loop) {
        // Explicit leave mid-game
        const simP = room.loop.sim.players.get(member.playerId);
        if (simP) {
          simP.connected = false;
          if (room.state.allowAiTakeover) simP.aiTakeover = true;
        }
      }
      return;
    }

    // Mid-game unexpected disconnect: keep session token alive & trigger AI takeover after 10s grace
    if (slot) slot.connected = false;
    const simPlayer = room.loop?.sim.players.get(member.playerId);
    if (simPlayer) {
      simPlayer.connected = false;
      if (room.state.allowAiTakeover) {
        if (human.disconnectTimer) clearTimeout(human.disconnectTimer);
        human.disconnectTimer = setTimeout(() => {
          const curSimP = room.loop?.sim.players.get(member.playerId);
          if (curSimP && !curSimP.connected) {
            curSimP.aiTakeover = true;
            this.broadcast(room, {
              type: 'chat_message',
              senderName: 'System',
              senderColor: '#d4a037',
              text: `${curSimP.name} disconnected — AI Commander has assumed temporary control.`,
              time: Date.now(),
            });
          }
        }, 10_000);
      }
    }
    this.broadcast(room, { type: 'room_updated', room: room.state });
  }

  private generateRoomCode(): string {
    for (let i = 0; i < 100; i++) {
      let code = '';
      for (let c = 0; c < 4; c++) {
        code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${crypto.randomInt(100, 999)}`;
  }

  private createInitialSlots(hostName: string): LobbySlot[] {
    const slots: LobbySlot[] = [];
    for (let i = 0; i < 8; i++) {
      const civ = CIVILIZATION_LIST[i % CIVILIZATION_LIST.length].id;
      const isHost = i === 0;
      const isDefaultAi = i === 1;
      slots.push({
        slotId: i,
        playerId: i + 1,
        name: isHost ? hostName : isDefaultAi ? 'AI Rival' : `Open Slot ${i + 1}`,
        civ,
        team: i % 2 === 0 ? 1 : 2,
        color: PLAYER_COLORS[i % PLAYER_COLORS.length],
        isAI: isDefaultAi,
        aiDifficulty: 'medium',
        occupied: isHost || isDefaultAi,
        ready: isHost || isDefaultAi,
        connected: isHost,
        isHost,
      });
    }
    return slots;
  }

  private createRoom(ws: WebSocket, rawName: string, providedToken?: string): void {
    this.handleDisconnect(ws, true);
    const playerName = (rawName || 'Raja').trim().slice(0, 24) || 'Raja';
    const roomCode = this.generateRoomCode();
    const sessionToken = providedToken || crypto.randomUUID();

    const state: LobbyRoomState = {
      roomCode,
      mode: 'skirmish',
      mapPreset: 'indo_gangetic',
      mapSize: 'medium',
      pace: 'blitz',
      allowAiTakeover: true,
      status: 'lobby',
      hostPlayerId: 1,
      slots: this.createInitialSlots(playerName),
      lanAddresses: this.lanAddresses,
      serverPort: this.serverPort,
    };

    const room: RoomInstance = {
      state,
      humans: new Map([[1, { ws, playerId: 1, sessionToken }]]),
      loop: null,
      lastActivityAt: Date.now(),
    };
    this.rooms.set(roomCode, room);
    this.socketMembership.set(ws, { roomCode, playerId: 1 });

    this.send(ws, {
      type: 'room_joined',
      roomCode,
      sessionToken,
      playerId: 1,
      room: state,
    });
  }

  private joinRoom(
    ws: WebSocket,
    rawCode: string,
    rawName: string,
    providedToken?: string,
  ): void {
    const roomCode = rawCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.send(ws, { type: 'error', message: `Room "${roomCode}" not found.` });
      return;
    }

    // Attempt transparent session reconnect if token matches an existing human in this room
    if (providedToken) {
      for (const h of room.humans.values()) {
        if (h.sessionToken === providedToken) {
          this.reconnectRoom(ws, roomCode, providedToken);
          return;
        }
      }
    }

    if (room.state.status !== 'lobby') {
      this.send(ws, { type: 'error', message: 'Match already in progress in this room.' });
      return;
    }

    this.handleDisconnect(ws, true);

    // Find first open slot, or replace an AI slot if all non-AI slots are occupied
    let slot = room.state.slots.find((s) => !s.occupied);
    if (!slot) {
      slot = room.state.slots.find((s) => s.isAI);
    }
    if (!slot) {
      this.send(ws, { type: 'error', message: 'Room is full (8/8 players).' });
      return;
    }

    const playerName = (rawName || `Commander ${slot.playerId}`).trim().slice(0, 24);
    const sessionToken = providedToken || crypto.randomUUID();
    slot.name = playerName;
    slot.isAI = false;
    slot.occupied = true;
    slot.connected = true;
    slot.ready = false;

    room.humans.set(slot.playerId, { ws, playerId: slot.playerId, sessionToken });
    room.lastActivityAt = Date.now();
    this.socketMembership.set(ws, { roomCode, playerId: slot.playerId });

    this.send(ws, {
      type: 'room_joined',
      roomCode,
      sessionToken,
      playerId: slot.playerId,
      room: room.state,
    });
    this.broadcast(room, { type: 'room_updated', room: room.state });
  }

  private reconnectRoom(ws: WebSocket, rawCode: string, sessionToken: string): void {
    const roomCode = rawCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.send(ws, { type: 'error', message: `Room "${roomCode}" expired or closed.` });
      return;
    }

    const human = Array.from(room.humans.values()).find((h) => h.sessionToken === sessionToken);
    if (!human) {
      this.send(ws, { type: 'error', message: 'Session token not recognized for this room.' });
      return;
    }

    if (human.disconnectTimer) {
      clearTimeout(human.disconnectTimer);
      human.disconnectTimer = undefined;
    }
    human.ws = ws;
    this.socketMembership.set(ws, { roomCode, playerId: human.playerId });

    const slot = room.state.slots.find((s) => s.playerId === human.playerId);
    if (slot) slot.connected = true;

    this.send(ws, {
      type: 'room_joined',
      roomCode,
      sessionToken,
      playerId: human.playerId,
      room: room.state,
    });

    if (room.loop && (room.state.status === 'playing' || room.state.status === 'ended')) {
      const simP = room.loop.sim.players.get(human.playerId);
      if (simP) {
        simP.connected = true;
        simP.aiTakeover = false;
      }
      this.send(ws, {
        type: 'game_started',
        playerId: human.playerId,
        map: room.loop.sim.map,
        snapshot: room.loop.getFullSnapshotFor(human.playerId),
      });
    }
    this.broadcast(room, { type: 'room_updated', room: room.state });
  }

  private updateRoomSettings(
    room: RoomInstance,
    playerId: number,
    msg: Extract<ClientMessage, { type: 'update_room_settings' }>,
  ): void {
    if (room.state.hostPlayerId !== playerId || room.state.status !== 'lobby') return;

    if (msg.mode) room.state.mode = msg.mode;
    if (msg.mapPreset) room.state.mapPreset = msg.mapPreset;
    if (msg.scenarioId !== undefined) room.state.scenarioId = msg.scenarioId;
    if (msg.mapSize) room.state.mapSize = msg.mapSize;
    if (msg.pace) room.state.pace = msg.pace;
    if (msg.allowAiTakeover !== undefined) room.state.allowAiTakeover = msg.allowAiTakeover;

    // Auto-apply historical scenario civs & teams to slots 0..1 when switching to a scenario
    if (room.state.mode === 'scenario' && room.state.scenarioId) {
      const sc = SCENARIOS[room.state.scenarioId];
      if (sc) {
        room.state.mapPreset = sc.mapPreset;
        room.state.mapSize = sc.mapSize;
        sc.sides.forEach((side, idx) => {
          const slot = room.state.slots[idx];
          if (slot) {
            slot.civ = side.civ;
            slot.team = side.team;
            slot.color = side.color;
            if (!slot.occupied) {
              slot.occupied = true;
              slot.isAI = true;
              slot.ready = true;
              slot.name = `${side.rulerName} (AI)`;
            }
          }
        });
      }
    }

    this.broadcast(room, { type: 'room_updated', room: room.state });
  }

  private updateSlot(
    room: RoomInstance,
    playerId: number,
    msg: Extract<ClientMessage, { type: 'update_slot' }>,
  ): void {
    if (room.state.status !== 'lobby') return;
    const slot = room.state.slots[msg.slotId];
    if (!slot) return;
    const isHost = room.state.hostPlayerId === playerId;
    const isSelf = slot.playerId === playerId;

    if (!isHost && !isSelf) return;

    if (msg.action === 'add_ai' && isHost && !slot.occupied) {
      slot.occupied = true;
      slot.isAI = true;
      slot.ready = true;
      slot.connected = false;
      slot.aiDifficulty = msg.aiDifficulty ?? 'medium';
      slot.name = `AI ${CIVILIZATION_LIST[slot.slotId % CIVILIZATION_LIST.length].name.split(' ')[0]}`;
    } else if (msg.action === 'remove_ai' && isHost && slot.isAI) {
      slot.occupied = false;
      slot.isAI = false;
      slot.ready = false;
      slot.name = `Open Slot ${slot.slotId + 1}`;
    } else if (msg.action === 'cycle_ai_diff' && isHost && slot.isAI) {
      slot.aiDifficulty =
        slot.aiDifficulty === 'easy'
          ? 'medium'
          : slot.aiDifficulty === 'medium'
            ? 'hard'
            : 'easy';
    } else {
      if (msg.civ) slot.civ = msg.civ;
      if (msg.team !== undefined) slot.team = Math.max(1, Math.min(4, msg.team));
      if (msg.color) slot.color = msg.color;
      if (msg.ready !== undefined && !slot.isAI) slot.ready = msg.ready;
      if (msg.name && isSelf) slot.name = msg.name.trim().slice(0, 24) || slot.name;
      if (msg.aiDifficulty && isHost && slot.isAI) slot.aiDifficulty = msg.aiDifficulty;
    }

    this.broadcast(room, { type: 'room_updated', room: room.state });
  }

  private startGame(room: RoomInstance, playerId: number): void {
    if (room.state.hostPlayerId !== playerId || room.state.status !== 'lobby') return;

    const activeSlots = room.state.slots.filter((s) => s.occupied);
    if (activeSlots.length < 2) {
      this.send(room.humans.get(playerId)?.ws ?? null, {
        type: 'error',
        message: 'At least 2 empires (human or AI) are required to start.',
      });
      return;
    }

    const config: MatchConfig = {
      mode: room.state.mode,
      mapPreset: room.state.mapPreset,
      scenarioId: room.state.mode === 'scenario' ? room.state.scenarioId : undefined,
      mapSize: room.state.mapSize,
      pace: room.state.pace,
      seed: Math.floor(Math.random() * 900_000) + 100_000,
      allowAiTakeover: room.state.allowAiTakeover,
      players: activeSlots.map((s) => ({
        id: s.playerId,
        name: s.name,
        civ: s.civ,
        team: s.team,
        color: s.color,
        isAI: s.isAI,
        aiDifficulty: s.aiDifficulty,
      })),
    };

    room.state.status = 'playing';
    room.loop = new AuthoritativeGameLoop(
      config,
      {
        onSnapshot: (pid, snapshot) => {
          const h = room.humans.get(pid);
          if (h?.ws) this.send(h.ws, { type: 'game_snapshot', snapshot });
        },
        onRawSnapshotBatch: (playerIds, serializedJson) => {
          for (let i = 0; i < playerIds.length; i++) {
            const h = room.humans.get(playerIds[i]);
            if (h?.ws) this.sendRaw(h.ws, serializedJson);
          }
        },
        onGameEnded: () => {
          room.state.status = 'ended';
          this.broadcast(room, { type: 'room_updated', room: room.state });
        },
      },
      () =>
        Array.from(room.humans.values())
          .filter((h) => h.ws !== null)
          .map((h) => h.playerId),
    );

    // Send initial map + snapshot to every connected human
    for (const h of room.humans.values()) {
      if (!h.ws) continue;
      this.send(h.ws, {
        type: 'game_started',
        playerId: h.playerId,
        map: room.loop.sim.map,
        snapshot: room.loop.getFullSnapshotFor(h.playerId),
      });
    }

    room.loop.start();
    this.broadcast(room, { type: 'room_updated', room: room.state });
  }

  private cleanupStaleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      const anyConnected = Array.from(room.humans.values()).some((h) => h.ws !== null);
      if (!anyConnected && now - room.lastActivityAt > 10 * 60_000) {
        this.destroyRoom(code);
      }
    }
  }

  private destroyRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    room.loop?.stop();
    for (const h of room.humans.values()) {
      if (h.disconnectTimer) clearTimeout(h.disconnectTimer);
    }
    this.rooms.delete(roomCode);
  }

  private send(ws: WebSocket | null, message: ServerMessage): void {
    if (!ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify(message));
  }

  private sendRaw(ws: WebSocket | null, serializedJson: string): void {
    if (!ws || ws.readyState !== 1) return;
    ws.send(serializedJson);
  }

  private broadcast(room: RoomInstance, message: ServerMessage): void {
    const payload = JSON.stringify(message);
    for (const h of room.humans.values()) {
      if (h.ws && h.ws.readyState === 1) {
        h.ws.send(payload);
      }
    }
  }
}
