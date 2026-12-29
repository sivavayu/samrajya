import {
  AIController,
  clearWireTickSharedCache,
  createWireTickSharedCache,
  GameSimulation,
  SIM_TICK_HZ,
  WirePlayerEncoder,
  type GameCommand,
  type GameEvent,
  type GameSnapshot,
  type MatchConfig,
  type WireGameSnapshot,
} from '@samrajya/shared';

export interface BroadcastCallbacks {
  onSnapshot: (playerId: number, snapshot: GameSnapshot | WireGameSnapshot) => void;
  /** Optional zero-duplicate pre-serialized broadcast path shared by all teammates on the same team! */
  onRawSnapshotBatch?: (playerIds: number[], serializedJson: string) => void;
  onGameEnded: (winnerTeam: number) => void;
}

/**
 * Authoritative 20 Hz simulation loop for a multiplayer room.
 * - Runs deterministic simulation & command execution at full 20 Hz (50 ms latency).
 * - Uses team-shared stateful delta wire encoders + single `JSON.stringify` per team
 *   (cuts 8-player 4v4 snapshot/encode/stringify CPU by 4x!).
 * - Adapts broadcast cadence cleanly in 600+ unit mega-battles (10 Hz -> 6.7 Hz) with 60 FPS client lerp.
 */
export class AuthoritativeGameLoop {
  readonly sim: GameSimulation;
  readonly ai = new AIController();
  private interval: NodeJS.Timeout | null = null;
  private bufferedEvents: GameEvent[] = [];
  private endedNotified = false;
  private teamEncoders = new Map<number, WirePlayerEncoder>();
  private sharedCache = createWireTickSharedCache();
  private teamHumansBuf = new Map<number, number[]>();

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
    const team = this.sim.players.get(playerId)?.team ?? playerId;
    const enc = this.teamEncoders.get(team);
    if (enc) enc.reset();
  }

  getFullSnapshotFor(playerId: number): GameSnapshot {
    this.resetPlayerWireEncoder(playerId);
    return this.sim.getSnapshot(playerId, []);
  }

  private getTeamEncoder(team: number): WirePlayerEncoder {
    let enc = this.teamEncoders.get(team);
    if (!enc) {
      enc = new WirePlayerEncoder();
      this.teamEncoders.set(team, enc);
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

    // 10 Hz broadcast in standard matches; smooth 6.67 Hz (every 3 sim ticks) in 600+ unit 6-8 player mega-battles!
    const broadcastEvery = this.sim.units.size > 600 ? 3 : 2;
    const shouldBroadcast = this.sim.tick % broadcastEvery === 0 || this.sim.winnerTeam !== null;
    if (shouldBroadcast) {
      const fogEvery = this.sim.units.size > 600 ? 6 : 4;
      const includeFog = this.sim.tick % fogEvery === 0 || this.sim.winnerTeam !== null;
      const events = this.bufferedEvents;
      this.bufferedEvents = [];
      clearWireTickSharedCache(this.sharedCache);

      // Group connected humans by team so all teammates share ONE getSnapshot, ONE encode, and ONE JSON.stringify!
      for (const arr of this.teamHumansBuf.values()) arr.length = 0;
      const humans = this.getConnectedHumanPlayerIds();
      for (let i = 0; i < humans.length; i++) {
        const pid = humans[i];
        const team = this.sim.players.get(pid)?.team ?? pid;
        let group = this.teamHumansBuf.get(team);
        if (!group) {
          group = [];
          this.teamHumansBuf.set(team, group);
        }
        group.push(pid);
      }

      for (const [team, members] of this.teamHumansBuf) {
        if (members.length === 0) continue;
        const repPlayerId = members[0];
        const snap = this.sim.getSnapshot(repPlayerId, events);
        const wireSnap = this.getTeamEncoder(team).encode(
          snap,
          repPlayerId,
          includeFog,
          this.sharedCache,
          team,
          members.length > 1,
        );
        if (this.callbacks.onRawSnapshotBatch) {
          const rawJson = JSON.stringify({ type: 'game_snapshot', snapshot: wireSnap });
          this.callbacks.onRawSnapshotBatch(members, rawJson);
        } else {
          for (let k = 0; k < members.length; k++) {
            this.callbacks.onSnapshot(members[k], wireSnap);
          }
        }
      }
    }

    if (this.sim.winnerTeam !== null && !this.endedNotified) {
      this.endedNotified = true;
      this.callbacks.onGameEnded(this.sim.winnerTeam);
      this.stop();
    }
  }
}
