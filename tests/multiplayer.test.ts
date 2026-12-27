import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '@samrajya/shared';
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
});
