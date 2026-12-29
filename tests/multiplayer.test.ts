import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  decodeFogRle,
  encodeFogRle,
  GameSimulation,
  isWireSnapshot,
  WirePlayerEncoder,
  WireSnapshotDecoder,
  type ClientMessage,
  type FogSnapshot,
  type ServerMessage,
} from '@samrajya/shared';
import { createSamrajyaServer } from '../server/src/index';

function connectClient(port: number) {
  return new Promise<{
    ws: WebSocket;
    send: (msg: ClientMessage) => void;
    waitFor: <T extends ServerMessage['type']>(
      type: T,
      predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
      timeoutMs?: number,
    ) => Promise<Extract<ServerMessage, { type: T }>>;
  }>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue: ServerMessage[] = [];
    const waiters: Array<{
      type: ServerMessage['type'];
      predicate?: (msg: ServerMessage) => boolean;
      resolve: (msg: ServerMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      const idx = waiters.findIndex(
        (w) => w.type === msg.type && (!w.predicate || w.predicate(msg)),
      );
      if (idx !== -1) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        send: (msg) => ws.send(JSON.stringify(msg)),
        waitFor: <T extends ServerMessage['type']>(
          type: T,
          predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
          timeoutMs = 4000,
        ) => {
          const existingIdx = queue.findIndex(
            (m) =>
              m.type === type &&
              (!predicate || predicate(m as Extract<ServerMessage, { type: T }>)),
          );
          if (existingIdx !== -1) {
            return Promise.resolve(
              queue.splice(existingIdx, 1)[0] as Extract<ServerMessage, { type: T }>,
            );
          }
          return new Promise<Extract<ServerMessage, { type: T }>>((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`Timeout waiting for ${type}`)), timeoutMs);
            waiters.push({
              type,
              predicate: predicate as ((m: ServerMessage) => boolean) | undefined,
              resolve: (m) => {
                clearTimeout(timer);
                res(m as Extract<ServerMessage, { type: T }>);
              },
            });
          });
        },
      });
    });

    ws.on('error', reject);
  });
}

describe('Authoritative WebSocket Multiplayer, Room Sync & Reconnects', () => {
  let srv: ReturnType<typeof createSamrajyaServer> | null = null;
  const openSockets: WebSocket[] = [];

  afterEach(async () => {
    for (const s of openSockets) {
      if (s.readyState <= 1) s.close();
    }
    openSockets.length = 0;
    if (srv) {
      await srv.close();
      srv = null;
    }
  });

  it('creates a 4-letter room, syncs 2 human players, runs 20Hz match, and reconnects via session token', async () => {
    srv = createSamrajyaServer(0, '127.0.0.1');
    const port = await srv.start();

    const host = await connectClient(port);
    openSockets.push(host.ws);
    host.send({ type: 'create_room', playerName: 'Rajaraja' });
    const hostJoined = await host.waitFor('room_joined');

    expect(hostJoined.roomCode).toMatch(/^[A-Z]{4}$/);
    expect(hostJoined.playerId).toBe(1);

    // Second player joins with room code
    const guest = await connectClient(port);
    openSockets.push(guest.ws);
    guest.send({ type: 'join_room', roomCode: hostJoined.roomCode, playerName: 'Shivaji' });
    const guestJoined = await guest.waitFor('room_joined');

    expect(guestJoined.roomCode).toBe(hostJoined.roomCode);
    expect(guestJoined.playerId).toBeGreaterThan(1);

    // Guest picks Maratha Confederacy
    guest.send({
      type: 'update_slot',
      slotId: guestJoined.playerId - 1,
      civ: 'maratha',
      ready: true,
    });
    const updated = await host.waitFor(
      'room_updated',
      (m) => m.room.slots.find((s) => s.playerId === guestJoined.playerId)?.civ === 'maratha',
    );
    const guestSlot = updated.room.slots.find((s) => s.playerId === guestJoined.playerId);
    expect(guestSlot?.civ).toBe('maratha');

    // Host starts match
    host.send({ type: 'start_game' });
    const hostStart = await host.waitFor('game_started');
    const guestStart = await guest.waitFor('game_started');
    expect(hostStart.map.width).toBeGreaterThanOrEqual(64);
    expect(guestStart.snapshot.players.length).toBeGreaterThanOrEqual(2);

    // Issue a real movement command & verify server tick advances in snapshots
    const hostUnits = hostStart.snapshot.units.filter((u) => u.ownerId === hostStart.playerId);
    host.send({
      type: 'game_command',
      command: { type: 'move', unitIds: [hostUnits[0].id], x: hostUnits[0].x + 2, y: hostUnits[0].y },
    });
    const snap = await host.waitFor('game_snapshot');
    expect(snap.snapshot.tick).toBeGreaterThan(0);

    // Guest disconnects and reconnects via session token mid-match!
    guest.ws.close();
    await new Promise((r) => setTimeout(r, 80));

    const reconnectedGuest = await connectClient(port);
    openSockets.push(reconnectedGuest.ws);
    reconnectedGuest.send({
      type: 'reconnect_room',
      roomCode: guestJoined.roomCode,
      sessionToken: guestJoined.sessionToken,
    });
    const reJoined = await reconnectedGuest.waitFor('room_joined');
    const reStarted = await reconnectedGuest.waitFor('game_started');

    expect(reJoined.playerId).toBe(guestJoined.playerId);
    expect(reStarted.snapshot.tick).toBeGreaterThan(0);
  });

  it('losslessly encodes/decodes 128x128 3-state Fog of War RLE with >20x compression', () => {
    const w = 128;
    const h = 128;
    const cells = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d1 = Math.hypot(x - 24, y - 24);
        const d2 = Math.hypot(x - 86, y - 62);
        cells[y * w + x] = d1 < 12 || d2 < 9 ? 2 : d1 < 28 || d2 < 20 ? 1 : 0;
      }
    }
    const fog: FogSnapshot = { width: w, height: h, version: 42, cells };
    const rle = encodeFogRle(fog);
    const decoded = decodeFogRle(rle);

    expect(decoded.width).toBe(w);
    expect(decoded.height).toBe(h);
    expect(decoded.version).toBe(42);
    expect(decoded.cells.length).toBe(cells.length);
    for (let i = 0; i < cells.length; i++) {
      if (decoded.cells[i] !== cells[i]) {
        throw new Error(`Fog mismatch at cell ${i}: got ${decoded.cells[i]}, want ${cells[i]}`);
      }
    }

    const rawBytes = JSON.stringify({ width: w, height: h, cells: Array.from(cells) }).length;
    const rleBytes = JSON.stringify(rle).length;
    expect(rawBytes / rleBytes).toBeGreaterThan(20);
  });

  it('round-trips compact delta WireGameSnapshots (units, delta resources, fog, effects) at >5x smaller size', () => {
    const sim = new GameSimulation({
      mapPreset: 'kaveri_delta',
      mapSize: 'large',
      pace: 'blitz',
      seed: 1337,
      players: [
        { id: 1, name: 'Chola', civ: 'chola', team: 1, color: '#e67e22', isAI: false },
        { id: 2, name: 'Mughal', civ: 'mughal', team: 2, color: '#3498db', isAI: false },
      ],
    });

    // Spawn 120 units in active skirmish + active gathering to exercise all fields
    for (let i = 0; i < 60; i++) {
      sim.createUnit(1, i % 3 === 0 ? 'war_elephant' : i % 3 === 1 ? 'velaikkarar' : 'cannon', 42 + (i % 10), 42 + Math.floor(i / 10));
      sim.createUnit(2, i % 3 === 0 ? 'zamburak' : i % 3 === 1 ? 'baan_cart' : 'lancer', 54 + (i % 10), 42 + Math.floor(i / 10));
    }
    sim.step();

    const encoder = new WirePlayerEncoder();
    const decoder = new WireSnapshotDecoder();

    // Frame 1: Full resource bootstrap + RLE fog
    const full1 = sim.getSnapshot(1, []);
    const wire1 = encoder.encode(full1, 1, true);
    expect(isWireSnapshot(wire1)).toBe(true);
    expect(wire1.rf).toBeDefined();
    expect(wire1.f).toBeDefined();

    const dec1 = decoder.decode(wire1);
    expect(dec1.units.length).toBe(full1.units.length);
    expect(dec1.buildings.length).toBe(full1.buildings.length);
    expect(dec1.resources.length).toBe(full1.resources.length);
    expect(dec1.fog?.cells.length).toBe(full1.fog?.cells.length);
    for (let i = 0; i < full1.fog!.cells.length; i++) {
      expect(dec1.fog!.cells[i]).toBe(full1.fog!.cells[i]);
    }

    // Mutate one explored resource (chop) & deplete another explored resource, then step sim!
    const rMut = sim.resources.get(full1.resources[0].id)!;
    const rDel = sim.resources.get(full1.resources[1].id)!;
    rMut.amount = Math.max(1, rMut.amount - 25);
    rMut.chopHits = 2;
    sim.resources.delete(rDel.id);
    sim.step();

    // Frame 2: Delta resources only (no rf!), unchanged fog omitted!
    const full2 = sim.getSnapshot(1, []);
    const wire2 = encoder.encode(full2, 1, true);
    expect(wire2.rf).toBeUndefined();
    expect(wire2.ru?.some((t) => t[0] === rMut.id && t[5] === Math.round(rMut.amount))).toBe(true);
    expect(wire2.rr?.includes(rDel.id)).toBe(true);

    const dec2 = decoder.decode(wire2);
    expect(dec2.resources.length).toBe(full2.resources.length);
    const decodedMut = dec2.resources.find((r) => r.id === rMut.id);
    expect(decodedMut?.amount).toBe(Math.round(rMut.amount));
    expect(decodedMut?.chopHits).toBe(2);
    expect(dec2.resources.find((r) => r.id === rDel.id)).toBeUndefined();

    // Verify massive wire compression (>8x smaller than raw GameSnapshot JSON even before deflate!)
    // AND verify stateful unit/building/effect/player deltas omit unchanged entities!
    expect(wire2.uf).toBeUndefined();
    expect(wire2.bf).toBeUndefined();
    expect(wire2.ef).toBeUndefined();
    const rawSize = JSON.stringify(full2).length;
    const wireSize = JSON.stringify(wire2).length;
    expect(rawSize / wireSize).toBeGreaterThan(8);
  });

  it('handles 8 live WebSocket players with 1,200+ simultaneous fighting & working units cleanly', async () => {
    srv = createSamrajyaServer(0, '127.0.0.1');
    const port = await srv.start();

    const clients = await Promise.all(Array.from({ length: 8 }, () => connectClient(port)));
    for (const c of clients) openSockets.push(c.ws);

    clients[0].send({ type: 'create_room', playerName: 'Host_P1' });
    const hostJoined = await clients[0].waitFor('room_joined');
    const code = hostJoined.roomCode;

    clients[0].send({ type: 'update_slot', slotId: 1, action: 'remove_ai' });
    await new Promise((r) => setTimeout(r, 40));

    for (let i = 1; i < 8; i++) {
      clients[i].send({ type: 'join_room', roomCode: code, playerName: `Player_${i + 1}` });
      await clients[i].waitFor('room_joined');
    }

    const civs = ['chola', 'mughal', 'rajput', 'maratha', 'vijayanagara', 'sultanate', 'kakatiya', 'chola'] as const;
    for (let i = 0; i < 8; i++) {
      clients[i].send({ type: 'update_slot', slotId: i, civ: civs[i], team: (i % 2) + 1, ready: true });
    }
    await new Promise((r) => setTimeout(r, 60));

    clients[0].send({ type: 'start_game' });
    const starts = await Promise.all(clients.map((c) => c.waitFor('game_started')));
    const decoders = starts.map((s) => {
      const dec = new WireSnapshotDecoder();
      dec.seedFromFull(s.snapshot);
      return dec;
    });

    // Spawn 150 units per player = 1,200 active units (50 villagers + 100 army per player)!
    const room = (srv.rooms as unknown as { rooms: Map<string, { loop: { sim: GameSimulation } }> }).rooms.get(code)!;
    const sim = room.loop.sim;
    const cx = sim.map.width / 2;
    const cy = sim.map.height / 2;
    for (let pid = 1; pid <= 8; pid++) {
      const ids: number[] = [];
      const sideX = pid % 2 === 1 ? cx - 9 : cx + 4;
      const sideY = pid <= 4 ? cy - 7 : cy + 3;
      for (let k = 0; k < 100; k++) {
        const uType = k % 4 === 0 ? 'war_elephant' : k % 4 === 1 ? 'cannon' : k % 4 === 2 ? 'lancer' : 'khandayat';
        const u = sim.createUnit(pid, uType, sideX + (k % 10) * 0.6, sideY + Math.floor(k / 10) * 0.7);
        ids.push(u.id);
      }
      for (let k = 0; k < 50; k++) {
        sim.createUnit(pid, 'villager', 6 + (pid * 5) % 40, 6 + (k % 10) * 0.6);
      }
      sim.applyCommand(pid, { type: 'move', unitIds: ids, x: cx, y: cy, attackMove: true });
    }
    expect(sim.units.size).toBeGreaterThanOrEqual(1200);

    // Wait for all 8 clients to receive & decode stateful delta snapshots at tick >= 6
    const snaps = await Promise.all(
      clients.map((c) => c.waitFor('game_snapshot', (m) => m.snapshot.tick >= 6, 6000)),
    );
    for (let i = 0; i < 8; i++) {
      expect(isWireSnapshot(snaps[i].snapshot)).toBe(true);
      const decoded = decoders[i].decode(snaps[i].snapshot);
      expect(decoded.tick).toBeGreaterThanOrEqual(6);
      expect(decoded.players.length).toBe(8);
      expect(decoded.units.length).toBeGreaterThan(100);
    }
  });

  it('syncs 4 live WebSocket players in a 240-unit extreme battle smoothly with compact wire snapshots', async () => {
    srv = createSamrajyaServer(0, '127.0.0.1');
    const port = await srv.start();

    const clients = await Promise.all([
      connectClient(port),
      connectClient(port),
      connectClient(port),
      connectClient(port),
    ]);
    for (const c of clients) openSockets.push(c.ws);

    clients[0].send({ type: 'create_room', playerName: 'CholaHost' });
    const hostJoined = await clients[0].waitFor('room_joined');
    const code = hostJoined.roomCode;

    // Remove default AI in slot 1 so slots 1..3 hold real humans
    clients[0].send({ type: 'update_slot', slotId: 1, action: 'remove_ai' });
    await new Promise((r) => setTimeout(r, 40));

    for (let i = 1; i < 4; i++) {
      clients[i].send({ type: 'join_room', roomCode: code, playerName: `Empire_${i + 1}` });
      await clients[i].waitFor('room_joined');
    }

    const civs = ['chola', 'mughal', 'rajput', 'maratha'] as const;
    const teams = [1, 2, 1, 2];
    for (let i = 0; i < 4; i++) {
      clients[i].send({ type: 'update_slot', slotId: i, civ: civs[i], team: teams[i], ready: true });
    }
    await new Promise((r) => setTimeout(r, 60));

    clients[0].send({ type: 'start_game' });
    const starts = await Promise.all(clients.map((c) => c.waitFor('game_started')));
    const decoders = starts.map((s) => {
      const dec = new WireSnapshotDecoder();
      dec.seedFromFull(s.snapshot);
      return dec;
    });

    // Escalate live server sim to 240+ combat units colliding in center!
    const room = (srv.rooms as unknown as { rooms: Map<string, { loop: { sim: GameSimulation } }> }).rooms.get(code)!;
    const sim = room.loop.sim;
    const cx = sim.map.width / 2;
    const cy = sim.map.height / 2;
    for (let pid = 1; pid <= 4; pid++) {
      const ids: number[] = [];
      const sideX = pid === 1 || pid === 3 ? cx - 6 : cx + 3;
      const sideY = pid <= 2 ? cy - 5 : cy + 1;
      for (let k = 0; k < 60; k++) {
        const uType = k % 4 === 0 ? 'war_elephant' : k % 4 === 1 ? 'cannon' : k % 4 === 2 ? 'lancer' : 'khandayat';
        const u = sim.createUnit(pid, uType, sideX + (k % 10) * 0.7, sideY + Math.floor(k / 10) * 0.9);
        ids.push(u.id);
      }
      sim.applyCommand(pid, { type: 'move', unitIds: ids, x: cx, y: cy, attackMove: true });
    }

    // All 4 clients receive & decode multiple wire snapshots cleanly during the 240+ unit clash
    const snaps = await Promise.all(
      clients.map((c) => c.waitFor('game_snapshot', (m) => m.snapshot.tick >= 6, 5000)),
    );
    for (let i = 0; i < 4; i++) {
      expect(isWireSnapshot(snaps[i].snapshot)).toBe(true);
      const decoded = decoders[i].decode(snaps[i].snapshot);
      expect(decoded.tick).toBeGreaterThanOrEqual(6);
      expect(decoded.units.length).toBeGreaterThan(20);
      expect(decoded.resources.length).toBeGreaterThan(10);
    }
  });
});
