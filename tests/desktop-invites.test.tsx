import { renderToStaticMarkup } from 'react-dom/server';
import { OpenInApp } from '../src/ui/DesktopInviteLink';
import { BroadcastRoomRoute } from '../src/ui/BroadcastRoom';
import { MpEntry } from '../src/ui/mp/Lobby';
import {
  deepLinkForInvite,
  inviteFromLocation,
  parseDeepLinkInvite,
  routeForDeepLink,
} from '../src/ui/desktop-invite';
import { drainDesktopDeepLinks, installDesktopDeepLinks } from '../src/ui/desktop-deep-link';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
function eq(actual: unknown, expected: unknown, message: string) {
  checks++;
  if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
}

const TOKEN = '0123456789abcdef'.repeat(4);
const VIEW_TOKEN = 'fedcba9876543210'.repeat(4);
const CODE = 'BCDEF';
const ROOM_CODE = 'ABCDE';

// Deep-link round trips use only validated codes and tokens.
eq(deepLinkForInvite({ kind: 'room', code: ROOM_CODE }), `decisiondesk://invite?room=${ROOM_CODE}`, 'room deep link');
eq(deepLinkForInvite({ kind: 'broadcast', code: CODE, connection: 'crew', credential: TOKEN }), `decisiondesk://invite?bcast=${CODE}&crew=${TOKEN}`, 'crew deep link carries its invite token in the query');
eq(deepLinkForInvite({ kind: 'broadcast', code: CODE, connection: 'viewer', credential: VIEW_TOKEN }), `decisiondesk://invite?bcast=${CODE}&view=${VIEW_TOKEN}`, 'viewer deep link uses the view parameter');
eq(deepLinkForInvite({ kind: 'broadcast', code: CODE }), `decisiondesk://invite?bcast=${CODE}`, 'bare broadcast deep link');
const parsedRoom = parseDeepLinkInvite(`decisiondesk://invite?room=${ROOM_CODE}`);
ok(parsedRoom?.kind === 'room' && parsedRoom.code === ROOM_CODE, 'room deep link parses');
const parsedCrew = parseDeepLinkInvite(`decisiondesk://invite?bcast=${CODE}&crew=${TOKEN}`);
ok(parsedCrew?.kind === 'broadcast' && parsedCrew.connection === 'crew' && parsedCrew.credential === TOKEN && parsedCrew.code === CODE, 'crew deep link parses');
const parsedView = parseDeepLinkInvite(`decisiondesk://invite?bcast=${CODE}&view=${VIEW_TOKEN}`);
ok(parsedView?.kind === 'broadcast' && parsedView.connection === 'viewer' && parsedView.credential === VIEW_TOKEN, 'viewer deep link parses');
eq(parseDeepLinkInvite(`decisiondesk://invite?room=abcde`)?.kind, 'room', 'lowercase room code is normalized');
eq(routeForDeepLink(`decisiondesk://invite?bcast=${CODE}&view=${VIEW_TOKEN}`), `?bcast=${CODE}#view=${VIEW_TOKEN}`, 'deep link translates into an internal route');
eq(routeForDeepLink(`decisiondesk://invite?room=${ROOM_CODE}`), `?room=${ROOM_CODE}`, 'room deep link translates into an internal route');

// Untrusted deep links are rejected instead of navigating anywhere.
const rejected = [
  '',
  'not a url',
  `https://example.com/?room=${ROOM_CODE}`,
  `decisiondesk://evil?room=${ROOM_CODE}`,
  `decisiondesk://invite/evil?room=${ROOM_CODE}`,
  `decisiondesk://user@invite?room=${ROOM_CODE}`,
  'decisiondesk://invite:8080?room=ABCDE',
  'decisiondesk://invite?room=../evil',
  'decisiondesk://invite?room=ABCD',
  'decisiondesk://invite?room=ABCDEF',
  'decisiondesk://invite?room=IIIII',
  `decisiondesk://invite?room=${ROOM_CODE}&bcast=${CODE}`,
  `decisiondesk://invite?bcast=${CODE}&crew=not-a-token`,
  `decisiondesk://invite?bcast=${CODE}&crew=${TOKEN}&view=${VIEW_TOKEN}`,
  `decisiondesk://invite?bcast=${CODE}&view=${TOKEN.toUpperCase()}`,
  'decisiondesk://invite',
];
for (const raw of rejected) {
  eq(parseDeepLinkInvite(raw), null, `rejects ${raw || 'empty input'}`);
  eq(routeForDeepLink(raw), null, `no route for ${raw || 'empty input'}`);
}

// Web invite page detection covers room, crew, viewer and bare broadcast links without treating room creation as an invite.
eq(inviteFromLocation(`?room=abcde`, '')?.kind === 'room', true, 'room invite page detected');
ok(inviteFromLocation(`?bcast=${CODE}`, `#crew=${TOKEN}`)?.kind === 'broadcast', 'crew invite page detected');
ok(inviteFromLocation(`?bcast=${CODE}`, `#view=${VIEW_TOKEN}`)?.kind === 'broadcast', 'viewer invite page detected');
eq(inviteFromLocation(`?bcast=${CODE}`, '')?.kind, 'broadcast', 'bare broadcast page detected');
eq(inviteFromLocation('?bcast=new', ''), null, 'room creation is not an invite');
eq(inviteFromLocation(`?bcast=${CODE}&created=1`, ''), null, 'the director creation page is not an invite');
eq(inviteFromLocation(`?bcast=${CODE}`, '#crew=bad'), null, 'invalid invite token is ignored on the web page');
eq(inviteFromLocation('?room=IIIII', ''), null, 'invalid room code is ignored on the web page');
eq(inviteFromLocation(`?bcast=${CODE}`, `#crew=${TOKEN}&view=${VIEW_TOKEN}`), null, 'conflicting web invite credentials are ignored');

// The web option opens in a new tab so a missing app never replaces the invite page.
const link = renderToStaticMarkup(<OpenInApp invite={{ kind: 'room', code: ROOM_CODE }} />);
ok(link.includes('Open in app'), 'the app option is labelled Open in app');
ok(link.includes(`href="decisiondesk://invite?room=${ROOM_CODE}"`), 'the app option targets the desktop scheme');
ok(link.includes('target="_blank"') && link.includes('rel="noopener noreferrer"'), 'the app option opens a separate tab without an opener');
const crewLink = renderToStaticMarkup(<OpenInApp invite={{ kind: 'broadcast', code: CODE, connection: 'crew', credential: TOKEN }} />);
ok(crewLink.includes(`href="decisiondesk://invite?bcast=${CODE}&amp;crew=${TOKEN}"`), 'the app option carries broadcast invite tokens');

// The option is hidden inside the desktop shell.
const savedWindow = (globalThis as Record<string, unknown>).window;
(globalThis as Record<string, unknown>).window = { __TAURI__: { core: { invoke: async () => undefined } } };
try {
  eq(renderToStaticMarkup(<OpenInApp invite={{ kind: 'room', code: ROOM_CODE }} />), '', 'desktop shell hides the web app option');
} finally {
  if (savedWindow === undefined) delete (globalThis as Record<string, unknown>).window;
  else (globalThis as Record<string, unknown>).window = savedWindow;
}

// A room invite page keeps its join form and adds the app option.
const memoryStorage = (initial: Record<string, string> = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
};
const globals = globalThis as unknown as Record<string, unknown>;
const savedGlobals = {
  location: globals.location,
  localStorage: globals.localStorage,
  sessionStorage: globals.sessionStorage,
  WebSocket: globals.WebSocket,
  window: globals.window,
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

try {
  globals.localStorage = memoryStorage();
  const roomPage = renderToStaticMarkup(<MpEntry initialCode={ROOM_CODE} onClient={() => undefined} onBack={() => undefined} />);
  ok(roomPage.includes('Join a game') && roomPage.includes(ROOM_CODE), 'room invite page keeps the browser join flow');
  ok(roomPage.includes(`href="decisiondesk://invite?room=${ROOM_CODE}"`), 'room invite page adds Open in app');
  const bareEntry = renderToStaticMarkup(<MpEntry onClient={() => undefined} onBack={() => undefined} />);
  ok(!bareEntry.includes('Open in app'), 'plain join screen does not show an app invite');

  const renderBroadcast = (query: string, hash: string) => {
    globals.location = { origin: 'https://crew.test', pathname: '/', search: `?${query}`, hash };
    globals.localStorage = memoryStorage();
    globals.sessionStorage = memoryStorage();
    globals.WebSocket = FakeSocket;
    return renderToStaticMarkup(<BroadcastRoomRoute query={new URLSearchParams(query)} />);
  };
  const crewPage = renderBroadcast(`bcast=${CODE}`, `#crew=${TOKEN}`);
  ok(crewPage.includes('Join the crew'), 'crew invite page keeps the browser name form');
  ok(crewPage.includes(`href="decisiondesk://invite?bcast=${CODE}&amp;crew=${TOKEN}"`), 'crew invite page adds Open in app with the invite token');
  const viewerPage = renderBroadcast(`bcast=${CODE}`, `#view=${VIEW_TOKEN}`);
  ok(viewerPage.includes(`href="decisiondesk://invite?bcast=${CODE}&amp;view=${VIEW_TOKEN}"`), 'viewer invite page offers Open in app');
  const createdPage = renderBroadcast(`bcast=${CODE}&created=1`, '');
  ok(!createdPage.includes('Open in app'), 'created-director page does not offer Open in app');

  globals.window = { __TAURI__: { core: { invoke: async () => undefined } } };
  const desktopCrewPage = renderBroadcast(`bcast=${CODE}`, `#crew=${TOKEN}`);
  ok(!desktopCrewPage.includes('Open in app'), 'desktop shell hides Open in app inside broadcast rooms');
} finally {
  for (const [key, value] of Object.entries(savedGlobals)) {
    if (value === undefined) delete globals[key];
    else globals[key] = value;
  }
}

// Runtime bridge drains cold-start links and listens for forwarded second-instance links without logging secrets.
const navs: string[] = [];
const queue = [
  'https://evil.example/?room=ABCDE',
  `decisiondesk://invite?room=${ROOM_CODE}`,
  `decisiondesk://invite?bcast=${CODE}&crew=${TOKEN}`,
];
const eventNames: string[] = [];
let eventHandler: ((event: { payload: unknown }) => void) | undefined;
let unlistened = false;
const fakeDesktop = {
  __TAURI__: {
    core: {
      invoke: async (command: string) => {
        if (command === 'desktop_take_deep_links') return queue.splice(0);
        throw new Error('unexpected command');
      },
    },
    event: {
      listen: async (name: string, handler: (event: { payload: unknown }) => void) => {
        eventNames.push(name);
        eventHandler = handler;
        return () => { unlistened = true; };
      },
    },
  },
};
const logged: unknown[][] = [];
const original = { log: console.log, warn: console.warn, error: console.error };
console.log = (...args: unknown[]) => { logged.push(args); };
console.warn = (...args: unknown[]) => { logged.push(args); };
console.error = (...args: unknown[]) => { logged.push(args); };
try {
  const stop = installDesktopDeepLinks(fakeDesktop, (url) => navs.push(url));
  await new Promise((resolve) => setTimeout(resolve, 0));
  eq(eventNames.join(','), 'desktop://deep-links', 'desktop installs the deep-link event listener');
  eq(navs.length, 1, 'cold-start drain navigates once');
  eq(navs[0], `/?bcast=${CODE}#crew=${TOKEN}`, 'only the validated link becomes a same-origin route');
  queue.push(`decisiondesk://invite?room=${ROOM_CODE}`);
  eventHandler?.({ payload: null });
  await new Promise((resolve) => setTimeout(resolve, 0));
  eq(navs[1], `/?room=${ROOM_CODE}`, 'second-instance event navigates to the room inside the app');
  queue.push('decisiondesk://evil?room=ABCDE');
  eventHandler?.({ payload: null });
  await new Promise((resolve) => setTimeout(resolve, 0));
  eq(navs.length, 2, 'invalid forwarded links do nothing');
  stop();
  await new Promise((resolve) => setTimeout(resolve, 0));
  ok(unlistened, 'uninstall removes the deep-link listener');
  eq(await drainDesktopDeepLinks(undefined, () => { throw new Error('browser must not navigate'); }, '/'), false, 'drain is a no-op in a browser');
  const loggedText = logged.flat().map(String);
  ok(!loggedText.some((line) => /decisiondesk|desktop_take|ABCDE|BCDEF|0123456789abcdef|fedcba9876543210/.test(line)), 'invite links and credentials are never logged');
} finally {
  console.log = original.log;
  console.warn = original.warn;
  console.error = original.error;
}

console.log(`desktop invites: ${checks} checks passed`);
