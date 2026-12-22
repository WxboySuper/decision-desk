import { apiUrl, apiWsUrl, hasTauriShell, openBroadcastOutput, publicOrigin, shareUrl } from '../src/ui/desktop';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };

const SITE = 'https://decision-desk-simulator.alex-miller-6464.workers.dev';
const WEB = { protocol: 'https:', host: 'decision-desk.example', origin: 'https://decision-desk.example' };

// Web stays relative and same-origin.
eq(apiUrl('/api/rooms', ''), '/api/rooms', 'web keeps relative API URLs');
eq(apiWsUrl('/api/rooms/ABCDE/ws', '', { protocol: 'http:', host: '127.0.0.1:8787' }), 'ws://127.0.0.1:8787/api/rooms/ABCDE/ws', 'web uses ws on http');
eq(apiWsUrl('/api/rooms/ABCDE/ws', '', WEB), 'wss://decision-desk.example/api/rooms/ABCDE/ws', 'web uses wss on https');
eq(publicOrigin('', WEB), 'https://decision-desk.example', 'web share origin is this site');
eq(shareUrl('/?room=ABCDE', '', WEB), 'https://decision-desk.example/?room=ABCDE', 'web invite URL stays on this site');

// Desktop points API and socket calls at the live Worker, and invite links at the public site.
eq(apiUrl('/api/rooms', SITE), `${SITE}/api/rooms`, 'desktop API URL uses the live Worker');
eq(apiUrl('/api/rooms/ABCDE', `${SITE}/`), `${SITE}/api/rooms/ABCDE`, 'desktop API URL handles a trailing slash');
eq(apiWsUrl('/api/rooms/ABCDE/ws', SITE), 'wss://decision-desk-simulator.alex-miller-6464.workers.dev/api/rooms/ABCDE/ws', 'desktop socket uses wss on the live Worker');
eq(apiWsUrl('/api/rooms/ABCDE/ws', 'http://127.0.0.1:8787'), 'ws://127.0.0.1:8787/api/rooms/ABCDE/ws', 'desktop socket follows an http dev origin');
eq(publicOrigin(SITE), SITE, 'desktop share origin is the public site');
eq(shareUrl('/?room=ABCDE', SITE), `${SITE}/?room=ABCDE`, 'desktop invite URLs point at the public site');

// Shell detection is false in a browser and true only when Tauri exposes invoke().
ok(!hasTauriShell(undefined), 'no window is not a desktop shell');
ok(!hasTauriShell({}), 'a browser window is not a desktop shell');
ok(!hasTauriShell({ __TAURI__: { core: {} } }), 'a missing invoke is not a desktop shell');
ok(hasTauriShell({ __TAURI__: { core: { invoke: async () => undefined } } }), 'Tauri core.invoke marks the desktop shell');

const calls: { command: string; args?: Record<string, unknown> }[] = [];
const fake = { __TAURI__: { core: { invoke: async (command: string, args?: Record<string, unknown>) => { calls.push({ command, args }); return null; } } } };
ok(await openBroadcastOutput(fake), 'openBroadcastOutput reports success from the desktop shell');
eq(calls.length, 1, 'openBroadcastOutput invokes one native command');
eq(calls[0]!.command, 'open_broadcast_output', 'the native command opens the output window');
ok(!(await openBroadcastOutput(undefined)), 'openBroadcastOutput is a no-op in a browser');
eq(calls.length, 1, 'the browser no-op invokes nothing');

console.log(`desktop networking: ${checks} checks passed`);
