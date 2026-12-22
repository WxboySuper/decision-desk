import assert from 'node:assert/strict';
import { MpClient } from '../src/ui/mp/client';

let now = 10_000;
const originalNow = Date.now;
Date.now = () => now;

try {
  const client = new MpClient('WATCH', 'Viewer');
  const handle = (client as unknown as { handle(message: unknown): void }).handle.bind(client);
  const state = (overrides: Partial<NonNullable<MpClient['watch']>> = {}) => ({
    t: 10,
    playing: true,
    speedIdx: 3,
    at: 10_000,
    hold: false,
    votes: null,
    ...overrides,
  });

  assert.equal(client.watchTargetT(), 0, 'no watch state starts at zero');
  handle({ type: 'watch-state', state: state() });
  now += 2_000;
  assert.equal(client.watchTargetT(), 12, 'target extrapolates by the selected sim speed');
  now += 2_000;
  assert.equal(client.watchTargetT(), 14);

  handle({ type: 'watch-state', state: state({ playing: false, t: 13, at: now }) });
  assert.equal(client.watchTargetT(), 14, 'a delayed pause snapshot cannot make the target move backward');
  handle({ type: 'watch-state', state: state({ playing: true, hold: true, t: 14, at: now }) });
  assert.equal(client.watchTargetT(), 14, 'a held clock does not extrapolate');

  handle({ type: 'watch-state', state: state({ playing: false, t: 5, at: now }) });
  assert.equal(client.watchTargetT(), 5, 'a server rewind resets the monotonic target');
  handle({ type: 'watch-state', state: state({ t: 8, at: now + 1_000 }) });
  assert.equal(client.watchTargetT(), 8, 'a future snapshot does not extrapolate backward');
  handle({ type: 'watch-state', state: state({ t: 8, at: now }) });
  assert.equal(client.watchTargetT(), 8.16, 'the smoothed server clock offset is applied to the next snapshot');

  console.log('Watch client target extrapolation passed.');
} finally {
  Date.now = originalNow;
}
