import {
  DEFAULT_ROOM_OPTIONS,
  readCycleOptions,
  readBroadcastOptions,
  readPrimaryOptions,
  type RoomOptions,
} from '../shared/protocol';
import { Room } from './room';
import { UserStore } from './user-store';
import { authRoute, readSession, clearSessionCookie, hasAuthConfig, hasValidCsrfHeaders } from './auth';
import { desktopPreflight, withDesktopCors } from '../shared/desktop-cors';

export { Room };
export { UserStore };

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  USERS: DurableObjectNamespace<UserStore>;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  SYNC_ENABLED?: string;
  OAUTH_FETCH?: typeof fetch;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE = /^[A-HJ-NP-Z2-9]{5}$/;

function randomCode(): string {
  const values = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(values, value => CODE_ALPHABET[value % CODE_ALPHABET.length]).join('');
}

function randomSeed(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const values = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(values, value => alphabet[value % alphabet.length]).join('');
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function optionsForCreate(value: unknown): RoomOptions | null {
  if (value === undefined) return DEFAULT_ROOM_OPTIONS(randomSeed());
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Partial<RoomOptions>;
  const broadcast = readBroadcastOptions(input);
  if (broadcast === null) return null;
  const defaults = DEFAULT_ROOM_OPTIONS(randomSeed());
  const seed = input.seed === undefined ? defaults.seed : input.seed;
  const modes = input.modes === undefined ? defaults.modes : input.modes;
  const assist = input.assist === undefined ? defaults.assist : input.assist;
  const generationVersion = input.generationVersion === undefined ? (input.cycle !== undefined ? 5 : input.primary !== undefined ? 4 : defaults.generationVersion) : input.generationVersion;
  // Generation 1-3 rooms and primary rooms keep the county-based version 2 they always defaulted to.
  const houseGeographyVersion = input.houseGeographyVersion === undefined ? ((generationVersion ?? 5) >= 4 && input.primary === undefined ? defaults.houseGeographyVersion : 2) : input.houseGeographyVersion;
  const collectiveReports = input.collectiveReports === undefined ? defaults.collectiveReports : input.collectiveReports;
  const tooCloseProjections = input.tooCloseProjections === undefined ? defaults.tooCloseProjections : input.tooCloseProjections;
  if (typeof tooCloseProjections !== 'boolean') return null;
  if (generationVersion !== 1 && generationVersion !== 2 && generationVersion !== 3 && generationVersion !== 4 && generationVersion !== 5 && generationVersion !== 6 && generationVersion !== 7) return null;
  const difficulty = generationVersion >= 4 ? input.difficulty ?? 'normal' : 'normal';
  if (houseGeographyVersion !== 1 && houseGeographyVersion !== 2 && houseGeographyVersion !== 3) return null;
  if (houseGeographyVersion === 3 && (generationVersion ?? 5) < 4) return null;
  if (typeof collectiveReports !== 'boolean') return null;
  if (!['calm', 'normal', 'wild', 'chaos', 'random'].includes(difficulty)) return null;
  if (typeof seed !== 'string' || !/^[A-Z0-9]{1,16}$/.test(seed)) return null;
  if (!modes || typeof modes !== 'object' || Array.isArray(modes)) return null;
  const modeBits = modes as RoomOptions['modes'];
  if (![modeBits.pres, modeBits.sen, modeBits.hou].every(bit => typeof bit === 'boolean')) return null;
  if (modeBits.gov !== undefined && typeof modeBits.gov !== 'boolean') return null;
  if (modeBits.gov && generationVersion < 3) return null;
  if (!modeBits.pres && !modeBits.sen && !modeBits.hou && !modeBits.gov) return null;
  if (!['rookie', 'analyst', 'veteran'].includes(assist)) return null;
  const primary = input.primary === undefined ? undefined : readPrimaryOptions(input.primary);
  if (primary === null || primary && ((generationVersion !== 3 && generationVersion !== 4) || !collectiveReports)) return null;
  const cycle = input.cycle === undefined ? undefined : readCycleOptions(input.cycle);
  if (cycle === null || cycle && (input.primary !== undefined || generationVersion !== 5)) return null;
  const watch = input.watch;
  if (watch !== undefined && (primary || !watch || typeof watch !== 'object' || !watch.observer || typeof watch.observer !== 'object' || Array.isArray(watch.observer))) return null;
  const reports = cycle ? true : collectiveReports;
  const turnMinutes = nearestAllowed(input.turnMinutes ?? defaults.turnMinutes, [1, 2, 5, 10]);
  const turnSeconds = nearestAllowed(input.turnSeconds ?? defaults.turnSeconds, [0, 30, 60, 90, 120, 180]);
  if (turnMinutes === null || turnSeconds === null) return null;
  return {
    generationVersion,
    houseGeographyVersion,
    collectiveReports: reports,
    tooCloseProjections,
    difficulty,
    seed,
    modes: primary ? { pres: true, sen: false, hou: false } : cycle ? { pres: true, sen: modeBits.sen, hou: modeBits.hou, ...(modeBits.gov !== undefined ? { gov: modeBits.gov } : {}) } : { pres: modeBits.pres, sen: modeBits.sen, hou: modeBits.hou, ...(modeBits.gov !== undefined ? { gov: modeBits.gov } : {}) },
    ...(primary ? { primary } : {}),
    ...(cycle ? { cycle } : {}),
    ...(broadcast ? { broadcast } : {}),
    ...(watch ? { watch: { observer: { ...watch.observer } } } : {}),
    assist,
    turnMinutes,
    turnSeconds,
  };
}

function nearestAllowed(value: unknown, choices: number[]): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return choices.reduce((best, choice) => Math.abs(choice - value) < Math.abs(best - value) ? choice : best, choices[0]);
}

async function handleRooms(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/rooms' && request.method === 'POST') {
    let body: { options?: unknown };
    try {
      body = await request.json() as { options?: unknown };
    } catch {
      return json({ error: 'Invalid JSON body' }, 400);
    }
    const options = optionsForCreate(body?.options);
    if (!options) return json({ error: 'Invalid room options' }, 400);

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = randomCode();
      const roomId = env.ROOMS.idFromName(code);
      const response = await env.ROOMS.get(roomId).fetch('https://room/__create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ options, code }),
      });
      if (response.status === 201) {
        if (options.broadcast) {
          return Response.json({ code, ...await response.json<object>() }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
        }
        return json({ code }, 201);
      }
    }
    return json({ error: 'Could not allocate a room code' }, 503);
  }

  const wsMatch = url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{5})\/ws$/);
  if (wsMatch && request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
    const id = env.ROOMS.idFromName(wsMatch[1]);
    return env.ROOMS.get(id).fetch(request);
  }

  const statusMatch = url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{5})$/);
  if (statusMatch && request.method === 'GET') {
    const id = env.ROOMS.idFromName(statusMatch[1]);
    return env.ROOMS.get(id).fetch('https://room/__status');
  }

  if (url.pathname.startsWith('/api/rooms/') && !ROOM_CODE.test(url.pathname.split('/')[3] ?? '')) {
    return json({ error: 'Invalid room code' }, 400);
  }
  return env.ASSETS.fetch(request);
}

async function handleAccounts(request: Request, env: Env, url: URL): Promise<Response> {
  if (env.SYNC_ENABLED === 'false') return json({ error: 'disabled' }, 503);
  const auth = await authRoute(request, env);
  if (auth) return auth;
  if (!hasAuthConfig(env)) return json({ error: 'disabled' }, 503);
  const profile = await readSession(request, env.SESSION_SECRET);
  if (!profile) return json({ error: 'unauthorized' }, 401);
  if (request.method !== 'GET' && !hasValidCsrfHeaders(request, url)) return json({ error: 'csrf' }, 403);
  const syncPath = url.pathname.replace(/^\/api\/sync/, '');
  if (syncPath.split('/').some(segment => segment.startsWith('__'))) return json({ error: 'not_found' }, 404);
  const id = env.USERS.idFromName(profile.uid);
  const store = env.USERS.get(id);
  if (syncPath === '/account' && request.method === 'DELETE') {
    await store.fetch('https://user/__delete', { method: 'POST' });
    return new Response(null, { status: 204, headers: { 'Set-Cookie': clearSessionCookie() } });
  }
  return store.fetch(new Request(`https://user${syncPath}${url.search}`, request));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/api/sync/')) {
      const origin = request.headers.get('Origin');
      if (request.method === 'OPTIONS') {
        const preflight = desktopPreflight(origin);
        if (preflight) return preflight;
      }
      return withDesktopCors(origin, await handleAccounts(request, env, url));
    }
    if (url.pathname === '/api/rooms' || url.pathname.startsWith('/api/rooms/')) {
      // WebSocket upgrades are not CORS requests; pass the 101 response through untouched.
      const upgrade = request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
        && /^\/api\/rooms\/[A-HJ-NP-Z2-9]{5}\/ws$/.test(url.pathname);
      if (upgrade) return handleRooms(request, env, url);
      const origin = request.headers.get('Origin');
      if (request.method === 'OPTIONS') {
        const preflight = desktopPreflight(origin);
        if (preflight) return preflight;
      }
      return withDesktopCors(origin, await handleRooms(request, env, url));
    }
    return env.ASSETS.fetch(request);
  },
};
