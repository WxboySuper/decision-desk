/** Validation and routing for desktop invite links. Everything that arrives in a deep link is
 *  untrusted: only known room codes and broadcast invite tokens become internal app routes. */

export const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{5}$/;
export const BROADCAST_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export type InviteTarget =
  | { kind: 'room'; code: string }
  | {
      kind: 'broadcast';
      code: string;
      connection?: 'crew' | 'viewer';
      credential?: string;
    };

const validCode = (value: string | null): string | null => {
  if (value === null) return null;
  const code = value.toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
};

const validCredential = (value: string | null): string | null =>
  value !== null && BROADCAST_TOKEN_PATTERN.test(value) ? value : null;

/** Build the internal app route for an invite (always a query/fragment on the current page). */
export function internalInviteRoute(invite: InviteTarget): string {
  if (invite.kind === 'room') return `?room=${encodeURIComponent(invite.code)}`;
  const query = new URLSearchParams({ bcast: invite.code });
  const route = `?${query.toString()}`;
  if (!invite.connection || !invite.credential) return route;
  const key = invite.connection === 'viewer' ? 'view' : 'crew';
  return `${route}#${key}=${encodeURIComponent(invite.credential)}`;
}

/** The app link shown as "Open in app" on a web invite page. */
export function deepLinkForInvite(invite: InviteTarget): string {
  const params = new URLSearchParams();
  if (invite.kind === 'room') {
    params.set('room', invite.code);
    return `decisiondesk://invite?${params.toString()}`;
  }
  params.set('bcast', invite.code);
  if (invite.connection && invite.credential) {
    params.set(invite.connection === 'viewer' ? 'view' : 'crew', invite.credential);
  }
  return `decisiondesk://invite?${params.toString()}`;
}

/** Validate a `decisiondesk://invite?...` URL. Returns null for anything else. */
export function parseDeepLinkInvite(raw: string): InviteTarget | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'decisiondesk:') return null;
  if (url.hostname.toLowerCase() !== 'invite') return null;
  if (url.username || url.password || url.port) return null;
  if (url.pathname !== '' && url.pathname !== '/') return null;
  const params = url.searchParams;
  const room = params.get('room');
  const bcast = params.get('bcast');
  if ((room === null) === (bcast === null)) return null;
  if (room !== null) {
    const code = validCode(room);
    return code ? { kind: 'room', code } : null;
  }
  const code = validCode(bcast);
  if (!code) return null;
  const crew = params.get('crew');
  const view = params.get('view');
  if (crew !== null && view !== null) return null;
  if (crew !== null) {
    const credential = validCredential(crew);
    return credential ? { kind: 'broadcast', code, connection: 'crew', credential } : null;
  }
  if (view !== null) {
    const credential = validCredential(view);
    return credential ? { kind: 'broadcast', code, connection: 'viewer', credential } : null;
  }
  return { kind: 'broadcast', code };
}

/** Turn a validated deep link into an internal route, or null when it must be ignored. */
export function routeForDeepLink(raw: string): string | null {
  const invite = parseDeepLinkInvite(raw);
  return invite ? internalInviteRoute(invite) : null;
}

/** Read the invite carried by the current web page's query and fragment, when it is a valid one. */
export function inviteFromLocation(search: string, hash: string): InviteTarget | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const fragment = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const room = params.get('room');
  if (room !== null) {
    const code = validCode(room);
    return code ? { kind: 'room', code } : null;
  }
  const bcast = params.get('bcast');
  if (!bcast || bcast.toLowerCase() === 'new' || params.get('created') === '1') return null;
  const code = validCode(bcast);
  if (!code) return null;
  const crew = fragment.get('crew');
  const view = fragment.get('view');
  if (crew !== null && view !== null) return null;
  if (crew !== null) {
    const credential = validCredential(crew);
    return credential ? { kind: 'broadcast', code, connection: 'crew', credential } : null;
  }
  if (view !== null) {
    const credential = validCredential(view);
    return credential ? { kind: 'broadcast', code, connection: 'viewer', credential } : null;
  }
  return { kind: 'broadcast', code };
}
