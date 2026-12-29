import type {
  AIDifficulty,
  CivId,
  GameCommand,
  GamePace,
  GameSnapshot,
  MapGrid,
  MapPresetId,
  ScenarioId,
} from './types.js';
import type { WireGameSnapshot } from './netWire.js';

export interface LobbySlot {
  slotId: number; // 0..7
  playerId: number; // 1..8
  name: string;
  civ: CivId;
  team: number;
  color: string;
  isAI: boolean;
  aiDifficulty: AIDifficulty;
  occupied: boolean;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyRoomState {
  roomCode: string;
  mode: 'skirmish' | 'scenario';
  mapPreset: MapPresetId;
  scenarioId?: ScenarioId;
  mapSize: 'small' | 'medium' | 'large';
  pace: GamePace;
  allowAiTakeover: boolean;
  status: 'lobby' | 'playing' | 'ended';
  hostPlayerId: number;
  slots: LobbySlot[];
  lanAddresses: string[];
  serverPort: number;
}

export type ClientMessage =
  | { type: 'create_room'; playerName: string; sessionToken?: string }
  | { type: 'join_room'; roomCode: string; playerName: string; sessionToken?: string }
  | { type: 'reconnect_room'; roomCode: string; sessionToken: string }
  | { type: 'leave_room' }
  | {
      type: 'update_room_settings';
      mode?: 'skirmish' | 'scenario';
      mapPreset?: MapPresetId;
      scenarioId?: ScenarioId;
      mapSize?: 'small' | 'medium' | 'large';
      pace?: GamePace;
      allowAiTakeover?: boolean;
    }
  | {
      type: 'update_slot';
      slotId: number;
      civ?: CivId;
      team?: number;
      color?: string;
      ready?: boolean;
      name?: string;
      action?: 'add_ai' | 'remove_ai' | 'cycle_ai_diff' | 'kick';
      aiDifficulty?: AIDifficulty;
    }
  | { type: 'start_game' }
  | { type: 'game_command'; command: GameCommand }
  | { type: 'chat'; text: string }
  | { type: 'ping'; clientTime: number };

export type ServerMessage =
  | {
      type: 'room_joined';
      roomCode: string;
      sessionToken: string;
      playerId: number;
      room: LobbyRoomState;
    }
  | { type: 'room_updated'; room: LobbyRoomState }
  | {
      type: 'game_started';
      playerId: number;
      map: MapGrid;
      snapshot: GameSnapshot;
    }
  | { type: 'game_snapshot'; snapshot: GameSnapshot | WireGameSnapshot }
  | { type: 'chat_message'; senderName: string; senderColor: string; text: string; time: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; clientTime: number; serverTime: number };
