import { DESKTOP_ORIGINS, desktopCorsHeaders, desktopPreflight, isDesktopOrigin, withDesktopCors } from '../src/shared/desktop-cors';

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; if (!value) throw new Error(message); };
const eq = (actual: unknown, expected: unknown, message: string) => { checks++; if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`); };

for (const origin of ['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']) {
  ok(isDesktopOrigin(origin), `${origin} is an allowed desktop origin`);
  ok((DESKTOP_ORIGINS as readonly string[]).includes(origin), `${origin} is listed in the allow-list`);
  const headers = desktopCorsHeaders(origin);
  ok(headers, `${origin} gets CORS headers`);
  eq(headers?.['Access-Control-Allow-Origin'], origin, `${origin} is echoed exactly`);
  ok(String(headers?.Vary).toLowerCase().includes('origin'), `${origin} response varies by Origin`);
  const preflight = desktopPreflight(origin);
  ok(preflight, `${origin} gets a preflight response`);
  eq(preflight?.status, 204, `${origin} preflight is 204`);
  eq(preflight?.headers.get('access-control-allow-origin'), origin, `${origin} preflight echoes the origin`);
  ok(preflight?.headers.get('access-control-allow-methods')?.includes('POST'), `${origin} preflight allows POST`);
  ok(preflight?.headers.get('access-control-allow-headers')?.toLowerCase().includes('content-type'), `${origin} preflight allows JSON content type`);
}

// No wildcard: normal web origins and arbitrary origins get nothing.
for (const origin of [null, '', 'https://decision-desk-simulator.alex-miller-6464.workers.dev', 'https://evil.example', 'http://tauri.localhost.evil.example']) {
  ok(!isDesktopOrigin(origin), `${String(origin)} is not an allowed desktop origin`);
  eq(desktopCorsHeaders(origin), null, `${String(origin)} gets no CORS headers`);
  eq(desktopPreflight(origin), null, `${String(origin)} gets no preflight response`);
}

const response = await withDesktopCors('http://tauri.localhost', Response.json({ code: 'ABCDE' }, { status: 201 }));
checks++;
if (response.status !== 201 || response.headers.get('access-control-allow-origin') !== 'http://tauri.localhost') throw new Error('allowed response keeps status and gets the origin header');
eq((await response.json() as { code: string }).code, 'ABCDE', 'allowed response body is unchanged');

const untouched = await withDesktopCors('https://evil.example', Response.json({ ok: true }));
checks++;
if (untouched.headers.has('access-control-allow-origin')) throw new Error('disallowed response gets no origin header');
eq((await untouched.json() as { ok: boolean }).ok, true, 'disallowed response body is unchanged');

console.log(`desktop CORS: ${checks} checks passed`);
