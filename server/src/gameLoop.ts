import {
  AIController,
  GameSimulation,
  SIM_TICK_HZ,
  type GameCommand,
  type GameEvent,
  type GameSnapshot,
  type MatchConfig,
} from '@samrajya/shared';

export interface BroadcastCallbacks {
  onSnapshot: (playerId: number, snapshot: GameSnapshot) => void;
  onGameEnded: (winnerTeam: number) => void;
}

/**
 * Authoritative 20 Hz simulation loop for a multiplayer room.
 * Runs deterministic sim at 20 Hz and pushes interpolated state snapshots to clients
 * (including Fog of War every 4 ticks to keep network payloads lean).
 */
export class AuthoritativeGameLoop {
  readonly sim: GameSimulation;
  readonly ai = new AIController();
  private interval: NodeJS.Timeout | null = null;
  private bufferedEvents: GameEvent[] = [];
  private endedNotified = false;

  constructor(
    config: MatchConfig,
    private readonly callbacks: BroadcastCallbacks,
    private readonly getConnectedHumanPlayerIds: () => number[],
  ) {
    this.sim = new GameSimulation(config);
  }

  start(): void {
    if (this.interval) return;
    const tickMs = Math.round(1000 / SIM_TICK_HZ);
    this.interval = setInterval(() => this.onTick(), tickMs);
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  submitCommand(playerId: number, command: GameCommand): void {
    this.sim.applyCommand(playerId, command);
  }

  getFullSnapshotFor(playerId: number): GameSnapshot {
    return this.sim.getSnapshot(playerId, []);
  }

  private onTick(): void {
    this.ai.update(this.sim);
    this.sim.step();

    const newEvents = this.sim.consumeEvents();
    if (newEvents.length > 0) {
      this.bufferedEvents.push(...newEvents);
    }

    // Broadcast snapshots at 10 Hz (every 2 sim ticks) or immediately on victory
    const shouldBroadcast = this.sim.tick % 2 === 0 || this.sim.winnerTeam !== null;
    if (shouldBroadcast) {
      const includeFog = this.sim.tick % 4 === 0 || this.sim.winnerTeam !== null;
      const events = this.bufferedEvents;
      this.bufferedEvents = [];

      for (const playerId of this.getConnectedHumanPlayerIds()) {
        const snap = this.sim.getSnapshot(playerId, events);
        if (!includeFog) {
          snap.fog = undefined;
        }
        this.callbacks.onSnapshot(playerId, snap);
      }
    }

    if (this.sim.winnerTeam !== null && !this.endedNotified) {
      this.endedNotified = true;
      this.callbacks.onGameEnded(this.sim.winnerTeam);
      this.stop();
    }
  }
}
