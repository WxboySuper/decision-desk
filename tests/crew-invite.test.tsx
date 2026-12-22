import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { BroadcastRoomRoute } from '../src/ui/BroadcastRoom';

type StorageInit = Record<string, string>;
const memoryStorage = (initial: StorageInit = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
};
class FakeSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send() {}
  close() {}
}

const globals = globalThis as unknown as Record<string, unknown>;
const saved = {
  location: globals.location,
  localStorage: globals.localStorage,
  sessionStorage: globals.sessionStorage,
  WebSocket: globals.WebSocket,
};

function renderRoute(query: string, local: StorageInit = {}, session: StorageInit = {}, hash = '') {
  globals.location = { origin: 'https://crew.test', pathname: '/', search: `?${query}`, hash };
  globals.localStorage = memoryStorage(local);
  globals.sessionStorage = memoryStorage(session);
  globals.WebSocket = FakeSocket;
  try {
    return renderToStaticMarkup(<BroadcastRoomRoute query={new URLSearchParams(query)} />);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globals[key];
      else globals[key] = value;
    }
  }
}

try {
  // Issue #154: the room URL without a fragment must let a friend join with the crew code.
  const bare = renderRoute('bcast=ABCDE');
  assert.ok(!bare.includes('You need an invite link'), 'bare ?bcast=CODE no longer refuses the visitor');
  assert.ok(bare.includes('Join the crew'), 'bare ?bcast=CODE asks the visitor for a crew name');

  // Issue #154: creating a crew room opens a screen that actually shows the working invite link.
  const invites = JSON.stringify({ crew: 'crew-token', viewer: 'view-token' });
  const created = renderRoute('bcast=abcde&created=1', {
    'decision-desk:bcast:director:ABCDE': 'director-token',
    'dd-bcast-invites:ABCDE': invites,
  });
  assert.ok(created.includes('https://crew.test/?bcast=ABCDE#crew=crew-token'), 'the created room shows the crew invite link');
  assert.ok(created.includes('Open the control room'), 'the invite screen offers the control room');

  // Issue #155: a returning member with a stored resume credential is not asked to join again.
  const resumed = renderRoute('bcast=ABCDE', { 'dd-broadcast-ABCDE': 'resume-token' }, {}, '#crew=invite-token');
  assert.ok(!resumed.includes('Join the crew'), 'a stored resume credential reconnects the returning member directly');

  console.log('crew invite route passed: bare room URLs join with the code and a created room shows its invite link.');
} finally {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete globals[key];
    else globals[key] = value;
  }
}
