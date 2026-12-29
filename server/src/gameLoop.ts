import {
  AIController,
  GameSimulation,
  SIM_TICK_HZ,
  WirePlayerEncoder,
  type GameCommand,
  type GameEvent,
  type GameSnapshot,
  type MatchConfig,
  type WireFogRle,
  type WireGameSnapshot,
  type WireUnitTuple,
} from '@samrajya/shared';

export interface BroadcastCallbacks {
  onSnapshot: (playerId: number, snapshot: GameSnapshot | WireGameSnapshot) => void;
  onGameEnded: (winnerTeam: number) => void;
}

/**
 * Authoritative 20 Hz simulation loop for a multiplayer room.
 * Runs deterministic sim at 20 Hz and pushes delta-compressed wire snapshots to clients
 * (RLE Fog of War, delta resources, compact unit/effect tuples, team-shared fog encoding).
 */
export class AuthoritativeGameLoop {
  readonly sim: GameSimulation;
  readonly ai = new AIController();
  private interval: NodeJS.Timeout | null = null;
  private bufferedEvents: GameEvent[] = [];
  private endedNotified = false;
  private wireEncoders = new Map<number, WirePlayerEncoder>();
  private teamFogCache = new Map<number, WireFogRle>();
  private sharedPublicUnitCache = new Map<number, WireUnitTuple>();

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

  resetPlayerWireEncoder(playerId: number): void {
    const enc = this.wireEncoders.get(playerId);
    if (enc) enc.reset();
  }

  getFullSnapshotFor(playerId: number): GameSnapshot {
    this.resetPlayerWireEncoder(playerId);
    return this.sim.getSnapshot(playerId, []);
  }

  private getEncoder(playerId: number): WirePlayerEncoder {
    let enc = this.wireEncoders.get(playerId);
    if (!enc) {
      enc = new WirePlayerEncoder();
      this.wireEncoders.set(playerId, enc);
    }
    return enc;
  }

  private onTick(): void {
    this.ai.update(this.sim);
    this.sim.step();

    const newEvents = this.sim.consumeEvents();
    if (newEvents.length > 0) {
      this.bufferedEvents.push(...newEvents);
    }

    // Broadcast compact delta snapshots at 10 Hz (every 2 sim ticks) or immediately on victory
    const shouldBroadcast = this.sim.tick % 2 === 0 || this.sim.winnerTeam !== null;
    if (shouldBroadcast) {
      const includeFog = this.sim.tick % 4 === 0 || this.sim.winnerTeam !== null;
      const events = this.bufferedEvents;
      this.bufferedEvents = [];
      this.teamFogCache.clear();
      this.sharedPublicUnitCache.clear();

      const humans = this.getConnectedHumanPlayerIds();
      for (let i = 0; i < humans.length; i++) {
        const playerId = humans[i];
        const snap = this.sim.getSnapshot(playerId, events);
        const viewerTeam = this.sim.players.get(playerId)?.team;
        const wireSnap = this.getEncoder(playerId).encode(
          snap,
          playerId,
          includeFog,
          this.teamFogCache,
          viewerTeam,
          this.sharedPublicUnitCache,
        );
        this.callbacks.onSnapshot(playerId, wireSnap);
      }
    }

    if (this.sim.winnerTeam !== null && !this.endedNotified) {
      this.endedNotified = true;
      this.callbacks.onGameEnded(this.sim.winnerTeam);
      this.stop();
    }
  }
}
