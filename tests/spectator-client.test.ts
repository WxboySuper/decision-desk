import assert from 'node:assert/strict';
import { MpClient } from '../src/ui/mp/client';

// A spectator's socket has to send its join (spectate: true) or the server never seats it, so it stays in the
// lobby. The client must still send nothing but join and ping on a spectator socket.

class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket | null = null;
  readyState = 0;
  sent: Array<{ type: string } & Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.last = this;
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
}

const store = new Map<string, string>();
const originals = {
  WebSocket: (globalThis as { WebSocket?: unknown }).WebSocket,
  localStorage: (globalThis as { localStorage?: unknown }).localStorage,
  location: (globalThis as { location?: unknown }).location,
};
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
};
(globalThis as unknown as { location: unknown }).location = { protocol: 'http:', host: 'rooms.test' };

try {
  const spectator = new MpClient('SPECT', 'Watcher', { spectate: true });
  spectator.connect();
  const socket = FakeSocket.last!;
  socket.open();
  assert.deepEqual(
    socket.sent.map(message => message.type),
    ['join'],
    'a spectator socket sends its join when it opens',
  );
  assert.equal(socket.sent[0].spectate, true, 'the join asks to spectate');
  assert.equal(socket.sent[0].name, 'Watcher');

  // Room actions stay blocked for spectators, including the ones a host can send from the lobby.
  spectator.start();
  spectator.setOptions({} as never);
  spectator.submit(1, [{ contestId: 'PRES-OH', cand: 0 }]);
  spectator.advanceVote(1, true);
  spectator.reportReady(1);
  spectator.watchPlay(true);
  spectator.watchHold(3);
  spectator.watchRelease(3);
  spectator.watchSpeed(2);
  assert.deepEqual(socket.sent.map(message => message.type), ['join'], 'a spectator sends no room action');

  spectator.close(true);

  const player = new MpClient('PLAYR', 'Host');
  player.connect();
  const playerSocket = FakeSocket.last!;
  playerSocket.open();
  player.start();
  assert.deepEqual(playerSocket.sent.map(message => message.type), ['join', 'start'], 'players still send room actions');
  player.close(true);

  console.log('Spectator client join and action gating passed.');
} finally {
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = originals.WebSocket;
  (globalThis as unknown as { localStorage: unknown }).localStorage = originals.localStorage;
  (globalThis as unknown as { location: unknown }).location = originals.location;
}
