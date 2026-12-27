import {
  BROADCAST_JOBS, BROADCAST_LANE_OWNER,
  type BroadcastOp, type BroadcastOpMsg,
} from '../shared/broadcast';

type Fields = Record<string, unknown>;
const transitions = ['cut', 'wipe', 'push', 'dissolve', 'stinger'] as const;
const chambers = ['PRES', 'SEN', 'GOV', 'HOU'] as const;
const slots = ['closest', 'latestCall', 'justClosed', 'random'] as const;

function fields(value: unknown, keys: string): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => keys.split(' ').includes(key));
}
function oneOf(value: unknown, choices: readonly string[]): boolean {
  return typeof value === 'string' && choices.includes(value);
}
export function broadcastToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{64}$/.test(value);
}
function id(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z\d][a-z\d_.:+-]{0,159}$/i.test(value);
}
function text(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 160 && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}
function number(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
function integer(value: unknown, min: number, max: number): boolean {
  return number(value, min, max) && Number.isInteger(value);
}
function list(value: unknown, max: number, check: (item: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.length <= max && value.every(check);
}
function ids(value: unknown, max: number): value is string[] {
  return list(value, max, id) && new Set(value).size === value.length;
}
/** Feed item ids a client can name. Primary season adds `night:<date>` and `nominee:<party>`. */
function feedId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.startsWith('night:')) return /^\d{4}-\d{2}-\d{2}$/.test(value.slice('night:'.length));
  if (value.startsWith('nominee:')) return oneOf(value.slice('nominee:'.length), ['D', 'R']);
  return id(value);
}
function feedIds(value: unknown, max: number): value is string[] {
  return list(value, max, feedId) && new Set(value).size === value.length;
}
function items(value: unknown, check: (item: unknown) => boolean): boolean {
  return list(value, 32, check) && new Set(value.map(item => (item as Fields).id)).size === value.length;
}
function shot(value: unknown): boolean {
  if (fields(value, 'kind view') && value.kind === 'chamber') return oneOf(value.view, ['president', 'senate', 'governors', 'house']);
  if (fields(value, 'kind contestId tonight') && value.kind === 'race') return id(value.contestId) && (value.tonight === undefined || value.tonight === true);
  if (fields(value, 'kind view party') && value.kind === 'primary') return value.view === 'delegates' && (value.party === undefined || oneOf(value.party, ['D', 'R']));
  if (fields(value, 'kind board contestId') && value.kind === 'board' && (value.board === 'countyVote' || value.board === 'voteType' || value.board === 'swingCounties' || value.board === 'polls')) return id(value.contestId);
  return fields(value, 'kind board state closeT office tonight') && value.kind === 'board'
    && (value.tonight === undefined || value.tonight === true)
    // 'rivalCalls' was removed; it stays accepted so a room restored from older state is not refused. It never airs.
    && oneOf(value.board, ['asWeStand', 'presPath', 'housePath', 'primaryNight', 'delegateCount', 'pickups', 'closest', 'stillCounting', 'comingUp', 'justClosed', 'topOfHour', 'watchlist', 'stateRoundup', 'rivalCalls', 'turnout'])
    && (value.state === undefined || (typeof value.state === 'string' && /^[A-Z]{2}$/.test(value.state)))
    && (value.closeT === undefined || number(value.closeT, 0, Number.MAX_SAFE_INTEGER))
    && (value.office === undefined || oneOf(value.office, chambers));
}
function picture(value: unknown): boolean {
  return (fields(value, 'kind') && value.kind === 'auto')
    || (fields(value, 'kind shot') && value.kind === 'manual' && shot(value.shot));
}
function lowerThird(value: unknown): boolean {
  return (fields(value, 'kind') && oneOf(value.kind, ['auto', 'off']))
    || (fields(value, 'kind chamber') && value.kind === 'balance' && oneOf(value.chamber, chambers))
    || (fields(value, 'kind contestId') && value.kind === 'race' && id(value.contestId));
}
function banner(value: unknown): boolean {
  return fields(value, 'tag text tone') && text(value.tag) && text(value.text) && oneOf(value.tone, ['first', 'rival', 'close']);
}
function crawl(value: unknown): boolean {
  return (fields(value, 'kind') && oneOf(value.kind, ['auto', 'off']))
    || (fields(value, 'kind lines') && value.kind === 'written' && list(value.lines, 8, text));
}
function overlaySpec(value: unknown): boolean {
  if (fields(value, 'kind feedIds method style') && value.kind === 'calls') {
    return feedIds(value.feedIds, 20) && value.feedIds.length > 0 && oneOf(value.method, ['graphic', 'banner', 'crawl', 'batch'])
      && (value.style === undefined || oneOf(value.style, ['cutscene', 'alert']));
  }
  if (fields(value, 'kind feedId method') && value.kind === 'correction') return feedId(value.feedId) && oneOf(value.method, ['graphic', 'crawl']);
  if (fields(value, 'kind closeT mode feedId') && value.kind === 'closing') {
    return number(value.closeT, 0, Number.MAX_SAFE_INTEGER) && oneOf(value.mode, ['live', 'preview', 'replay'])
      && (value.feedId === undefined || feedId(value.feedId));
  }
  if (fields(value, 'kind date feedId') && value.kind === 'night') {
    return typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date)
      && (value.feedId === undefined || feedId(value.feedId));
  }
  if (fields(value, 'kind party index feedId') && value.kind === 'nomination') {
    return oneOf(value.party, ['D', 'R']) && integer(value.index, 0, 63)
      && (value.feedId === undefined || feedId(value.feedId));
  }
  return (fields(value, 'kind eventId event') && value.kind === 'event' && id(value.eventId)
    && (value.event === undefined || validEvent(value.event)))
    || (fields(value, 'kind feedId') && value.kind === 'alert' && feedId(value.feedId));
}
function validEvent(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  try { if (JSON.stringify(value).length > 4096) return false; } catch { return false; }
  const visit = (v: unknown): boolean => {
    if (typeof v === 'string') return v.length <= 400 && !/[\u0000-\u001f\u007f-\u009f]/.test(v);
    if (Array.isArray(v)) return v.every(visit);
    if (v && typeof v === 'object') return Object.values(v).every(visit);
    return v === null || ['number', 'boolean'].includes(typeof v);
  };
  return visit(value);
}
function airPatch(value: unknown): boolean {
  return fields(value, 'lowerThird banner crawl overlays') && Object.keys(value).length > 0
    && (value.lowerThird === undefined || lowerThird(value.lowerThird))
    && (value.banner === undefined || value.banner === null || banner(value.banner))
    && (value.crawl === undefined || crawl(value.crawl))
    && (value.overlays === undefined || list(value.overlays, 16, overlay =>
      fields(overlay, 'spec transition') && overlaySpec(overlay.spec) && oneOf(overlay.transition, transitions)));
}
/** The random races filters: an offices list and a fixed set of choices for each setting. */
function randomRaceOptions(value: unknown): boolean {
  const choice = (v: unknown, allowed: readonly number[]) => typeof v === 'number' && allowed.includes(v);
  return fields(value, 'calledChance offices closeWithin minVoteIn') && oneOf(value.calledChance, ['occasional', 'frequent', 'off'])
    && list(value.offices, 4, office => oneOf(office, ['PRES', 'SEN', 'GOV', 'HOU']))
    && choice(value.closeWithin, [0, 2, 5, 10]) && choice(value.minVoteIn, [0, 5, 10, 25, 50]);
}
function playlistItem(value: unknown): boolean {
  if (!fields(value, 'id source seconds transition raceSeconds randomRaces') || !id(value.id) || !number(value.seconds, 3, 600) || !oneOf(value.transition, transitions)) return false;
  const source = value.source;
  // A random period is the random races slot or a state roundup with no state (the default).
  const roundup = fields(source, 'kind shot') && source.kind === 'shot' && fields(source.shot, 'kind board closeT office') && source.shot.kind === 'board' && source.shot.board === 'stateRoundup' && source.shot.state === undefined;
  const random = (fields(source, 'kind slot') && source.kind === 'slot' && source.slot === 'random') || roundup;
  // Only a random item carries a race length, and it stays within the desk's limits.
  if ('raceSeconds' in value && (!random || !number(value.raceSeconds, 3, 120))) return false;
  // Only the random races slot carries filters; a random state roundup does not.
  const raceSlot = fields(source, 'kind slot') && source.kind === 'slot' && source.slot === 'random';
  if ('randomRaces' in value && (!raceSlot || !randomRaceOptions(value.randomRaces))) return false;
  return (fields(source, 'kind shot') && source.kind === 'shot' && shot(source.shot))
    || (fields(source, 'kind slot') && source.kind === 'slot' && oneOf(source.slot, slots));
}
function pin(value: unknown): boolean {
  if (!fields(value, 'id label entry') || !id(value.id) || !text(value.label)) return false;
  const entry = value.entry;
  return (fields(entry, 'kind shot') && entry.kind === 'shot' && shot(entry.shot))
    || (fields(entry, 'kind spec') && ((entry.kind === 'lowerThird' && lowerThird(entry.spec)) || (entry.kind === 'banner' && banner(entry.spec))))
    || (fields(entry, 'kind closeT') && entry.kind === 'pollClosing' && number(entry.closeT, 0, Number.MAX_SAFE_INTEGER))
    || (fields(entry, 'kind slot') && entry.kind === 'slot' && oneOf(entry.slot, slots));
}
function suggestion(value: unknown): boolean {
  if (!fields(value, 'id source note') || !id(value.id) || !text(value.note)) return false;
  const source = value.source;
  return (fields(source, 'kind shot') && source.kind === 'shot' && shot(source.shot))
    || (fields(source, 'kind feedId') && source.kind === 'story' && feedId(source.feedId))
    || (fields(source, 'kind spec label') && source.kind === 'overlay' && overlaySpec(source.spec) && text(source.label))
    || (fields(source, 'kind spec') && ((source.kind === 'lowerThird' && lowerThird(source.spec)) || (source.kind === 'banner' && banner(source.spec))))
    || (fields(source, 'kind lines') && source.kind === 'crawl' && list(source.lines, 8, text))
    || (fields(source, 'kind') && source.kind === 'auto');
}
function speed(value: unknown): boolean {
  return integer(value, -3, 8);
}

/** Static checks only. Phases 2–4 check live sim references, capacity and deadlines at commit time. */
function validOp(value: unknown): value is BroadcastOp {
  if (!value || typeof value !== 'object') return false;
  switch ((value as Fields).kind) {
    case 'assign': return fields(value, 'kind job memberId') && oneOf(value.job, BROADCAST_JOBS) && (value.memberId === null || id(value.memberId));
    case 'claim': case 'release': return fields(value, 'kind job') && oneOf(value.job, BROADCAST_JOBS);
    case 'backup-director': return fields(value, 'kind memberId') && (value.memberId === null || id(value.memberId));
    case 'revoke-crew': return fields(value, 'kind memberId') && id(value.memberId);
    case 'rotate-invite': return fields(value, 'kind connection credential') && oneOf(value.connection, ['crew', 'viewer']) && broadcastToken(value.credential);
    case 'go-live': case 'next-stage': case 'restart-night': return fields(value, 'kind');
    case 'desk-mode': return fields(value, 'kind mode') && oneOf(value.mode, ['ai', 'human']);
    case 'take':
      return fields(value, 'kind picture transition graphics directorTake') && (value.picture !== undefined || value.graphics !== undefined)
        && (value.picture === undefined || picture(value.picture))
        && (value.transition === undefined || (value.picture !== undefined && oneOf(value.transition, transitions)))
        && (value.graphics === undefined || airPatch(value.graphics))
        && (value.directorTake === undefined || (value.graphics !== undefined && value.directorTake === true));
    case 'overlay':
      return fields(value, 'kind action activeId') && oneOf(value.action, ['hold', 'resume', 'next', 'off']) && (value.activeId === null || id(value.activeId));
    case 'dismiss-feed': return fields(value, 'kind ids') && feedIds(value.ids, 100) && value.ids.length > 0;
    case 'playlist': return fields(value, 'kind items') && items(value.items, playlistItem);
    case 'playlist-jump': return fields(value, 'kind itemId') && id(value.itemId);
    case 'pins': return fields(value, 'kind items') && items(value.items, pin);
    case 'watchlist': return fields(value, 'kind contestIds') && ids(value.contestIds, 100);
    case 'suggest':
      return (fields(value, 'kind action suggestion') && value.action === 'add' && suggestion(value.suggestion))
        || (fields(value, 'kind action id') && value.action === 'dismiss' && id(value.id));
    case 'play': return fields(value, 'kind playing') && typeof value.playing === 'boolean';
    case 'speed': return fields(value, 'kind speedIdx') && speed(value.speedIdx);
    case 'hold-rules':
      return fields(value, 'kind rules') && fields(value.rules, 'closings major all')
        && [value.rules.closings, value.rules.major, value.rules.all].every(bit => typeof bit === 'boolean');
    case 'skip': return fields(value, 'kind until afterSpeedIdx capT') && oneOf(value.until, ['votes', 'closing', 'call']) && speed(value.afterSpeedIdx)
      && (value.capT === undefined || number(value.capT, 0, Number.MAX_SAFE_INTEGER));
    case 'hold-call': return fields(value, 'kind id') && feedId(value.id);
    case 'desk': {
      if (!fields(value, 'kind decision')) return false;
      const decision = value.decision;
      return (fields(decision, 'contestId cand tooClose') && id(decision.contestId) && (integer(decision.cand, -1, 9) || (decision.tooClose === true && decision.cand === undefined)))
        || (fields(decision, 'contestId retractCallId') && id(decision.contestId) && id(decision.retractCallId));
    }
    default: return false;
  }
}
export function isBroadcastOpId(value: unknown): value is string {
  return id(value);
}
export function validBroadcastOp(value: unknown): value is BroadcastOpMsg {
  return fields(value, 'type epoch opId bases op') && value.type === 'broadcast-op' && id(value.epoch) && id(value.opId)
    && fields(value.bases, Object.keys(BROADCAST_LANE_OWNER).join(' '))
    && Object.values(value.bases).every(base => integer(base, 0, Number.MAX_SAFE_INTEGER))
    && validOp(value.op);
}
