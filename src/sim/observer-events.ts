import type { ObserverEvent } from './observer-types';

/** Event payloads before the log assigns their stable id. */
export type ObserverEventInput = ObserverEvent extends infer E
  ? E extends ObserverEvent ? Omit<E, 'id'> : never
  : never;

type SerializedObserverEventLog = {
  events: ObserverEvent[];
  counts: Record<string, number>;
};

/** Append events with stable per-kind ids and chronological, insertion-stable ordering. */
export class ObserverEventLog {
  private events: ObserverEvent[] = [];
  private counts: Record<string, number> = {};

  push(event: ObserverEventInput): ObserverEvent {
    const n = (this.counts[event.kind] ?? 0) + 1;
    this.counts[event.kind] = n;
    const entry = { ...event, id: `${event.kind}:${n}` } as ObserverEvent;
    const last = this.events[this.events.length - 1];
    if (!last || last.t <= entry.t) {
      this.events.push(entry);
    } else {
      // Insert after equal-time entries to preserve stable ordering.
      let low = 0, high = this.events.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (this.events[middle].t <= entry.t) low = middle + 1;
        else high = middle;
      }
      this.events.splice(low, 0, entry);
    }
    return entry;
  }

  /** Index cursor: pass the prior result's next value to read only newly appended events. */
  from(index: number): { events: ObserverEvent[]; next: number } {
    const start = Math.max(0, Math.min(this.events.length, Math.floor(index)));
    return { events: this.events.slice(start), next: this.events.length };
  }

  /** Drop event kinds an older save logged that are no longer shown. */
  without(kinds: string[]): this {
    this.events = this.events.filter(event => !kinds.includes(event.kind));
    return this;
  }

  /** Return the earliest event timestamp strictly after `after`. */
  nextEventTime(after: number): number | undefined {
    for (const event of this.events) if (event.t > after) return event.t;
    return undefined;
  }

  toJSON(): SerializedObserverEventLog {
    return { events: this.events.map(event => ({ ...event })), counts: { ...this.counts } };
  }

  static fromJSON(value: string | SerializedObserverEventLog | ObserverEvent[]): ObserverEventLog {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    const log = new ObserverEventLog();
    if (Array.isArray(parsed)) {
      log.events = parsed.map(event => ({ ...event })) as ObserverEvent[];
      log.events.sort((a, b) => a.t - b.t);
      for (const event of log.events) {
        const match = /^(.*):(\d+)$/.exec(event.id);
        if (match) log.counts[match[1]] = Math.max(log.counts[match[1]] ?? 0, Number(match[2]));
      }
      return log;
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as SerializedObserverEventLog).events)) {
      throw new TypeError('Invalid observer event log JSON');
    }
    const data = parsed as SerializedObserverEventLog;
    log.events = data.events.map(event => ({ ...event }));
    log.events.sort((a, b) => a.t - b.t);
    log.counts = { ...data.counts };
    return log;
  }
}

/** Score closing polls by electoral votes plus one quarter per seat, capped at 538. */
export function pollsClosingWeight(units: { ev?: number; seats?: number }[]): number {
  const weight = units.reduce((sum, unit) => sum + Math.max(0, Number.isFinite(unit.ev) ? unit.ev! : 0)
    + 0.25 * Math.max(0, Number.isFinite(unit.seats) ? unit.seats! : 0), 0);
  return Math.min(538, weight);
}

export class AirtimeLog {
  private shown = new Set<string>();
  private entries: { contestId: string; t: number; reason: string }[] = [];

  mark(contestId: string, t: number, reason: string): void {
    this.shown.add(contestId);
    this.entries.push({ contestId, t, reason });
  }

  unseen(allIds: string[]): string[] {
    return allIds.filter(id => !this.shown.has(id));
  }
}
