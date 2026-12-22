import { DurableObject } from 'cloudflare:workers';
import type { Env } from './index';

const SAVE_MAX = 1_572_864, PORTRAIT_MAX = 307_200, QUOTA = 12_582_912, SAVES = 20, PORTRAITS = 10, WRITES_PER_DAY = 30;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const json = (value: unknown, status = 200, headers?: HeadersInit) => Response.json(value, { status, headers });
const bytes = (s: string) => new TextEncoder().encode(s).length;
async function readLimited(request: Request, limit: number): Promise<string | null> {
  const length = request.headers.get('Content-Length');
  if (length && Number(length) > limit) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(body);
}
function validSave(v: any): boolean {
  return !!v && typeof v === 'object' && !Array.isArray(v) && ID.test(v.id) && typeof v.name === 'string' && v.name.length <= 120 && Number.isFinite(v.savedAt) && typeof v.auto === 'boolean' && typeof v.clock === 'string' && v.clock.length <= 100 && (v.turn === null || Number.isInteger(v.turn)) && Number.isFinite(v.points) && Number.isInteger(v.calls) && v.calls >= 0 && ['live', 'turn'].includes(v.mode) && typeof v.seed === 'string' && v.seed.length <= 80 && v.setup && typeof v.setup === 'object' && v.snapshot && typeof v.snapshot === 'object';
}
export class UserStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS saves (id TEXT PRIMARY KEY, saved_at INTEGER NOT NULL, meta TEXT NOT NULL, record TEXT NOT NULL, etag TEXT NOT NULL, size INTEGER NOT NULL)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS portraits (key TEXT PRIMARY KEY, data TEXT NOT NULL, size INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS daily_write_limit (day INTEGER PRIMARY KEY, count INTEGER NOT NULL)');
  }
  private writeAllowed() {
    const day = Math.floor(Date.now() / 86_400_000);
    const daily = this.ctx.storage.sql.exec('SELECT count FROM daily_write_limit WHERE day = ?', day).toArray()[0] as { count: number } | undefined;
    if ((daily?.count ?? 0) >= WRITES_PER_DAY) return false;
    this.ctx.storage.sql.exec('INSERT INTO daily_write_limit(day,count) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1', day);
    this.ctx.storage.sql.exec('DELETE FROM daily_write_limit WHERE day < ?', day - 1);
    return true;
  }
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname.replace(/^\/__user\//, '/');
    if (path === '/__delete' && request.method === 'POST') {
      await this.ctx.storage.deleteAll();
      return new Response(null, { status: 204 });
    }
    if (request.method === 'GET' && path === '/saves') {
      const since = Number(new URL(request.url).searchParams.get('since') ?? 0);
      const rows = this.ctx.storage.sql.exec('SELECT id, saved_at, meta, etag, size FROM saves WHERE saved_at > ? ORDER BY saved_at DESC', Number.isFinite(since) ? since : 0).toArray() as any[];
      const data = rows.map(r => ({ ...JSON.parse(r.meta), savedAt: r.saved_at, etag: r.etag, size: r.size }));
      const etag = `W/"${rows.map(r => r.etag).join('.') }"`;
      if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'private, no-cache' } });
      return json(data, 200, { ETag: etag, 'Cache-Control': 'private, no-cache' });
    }
    const save = path.match(/^\/saves\/([A-Za-z0-9_-]{1,80})$/);
    if (save) {
      const id = save[1], row = this.ctx.storage.sql.exec('SELECT record, etag, saved_at FROM saves WHERE id=?', id).toArray()[0] as any;
      if (request.method === 'GET') return row ? json(JSON.parse(row.record), 200, { ETag: `"${row.etag}"` }) : json({ error: 'not_found' }, 404);
      if (request.method === 'DELETE') { if (!this.writeAllowed()) return json({ error: 'rate_limited' }, 429); this.ctx.storage.sql.exec('DELETE FROM saves WHERE id=?', id); return new Response(null, { status: 204 }); }
      if (request.method === 'PUT') {
        const body = await readLimited(request, SAVE_MAX);
        if (body === null) return json({ error: 'limit' }, 413);
        let value: any; try { value = JSON.parse(body); } catch { return json({ error: 'invalid' }, 400); }
        if (!validSave(value) || value.id !== id) return json({ error: 'invalid' }, 400);
        const record = JSON.stringify(value), size = bytes(record);
        if (size > SAVE_MAX) return json({ error: 'limit' }, 413);
        const { snapshot: _snapshot, ...meta } = value;
        const metaJson = JSON.stringify(meta);
        const etag = await hash(record);
        if (row?.etag === etag || row && Number(value.savedAt) <= Number(row.saved_at)) return new Response(null, { status: 204, headers: { ETag: `"${row.etag}"`, 'X-Saved-At': String(row.saved_at) } });
        if (!this.writeAllowed()) return json({ error: 'rate_limited' }, 429);
        if (!row && Number(this.ctx.storage.sql.exec('SELECT COUNT(*) n FROM saves').toArray()[0].n) >= SAVES) return json({ error: 'limit' }, 409);
        const total = Number(this.ctx.storage.sql.exec('SELECT COALESCE(SUM(size),0) n FROM saves').toArray()[0].n) + Number(this.ctx.storage.sql.exec('SELECT COALESCE(SUM(size),0) n FROM portraits').toArray()[0].n);
        if (total - Number(row ? this.ctx.storage.sql.exec('SELECT size FROM saves WHERE id=?', id).toArray()[0].size : 0) + size > QUOTA) return json({ error: 'quota' }, 413);
        this.ctx.storage.sql.exec('INSERT INTO saves(id,saved_at,meta,record,etag,size) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET saved_at=excluded.saved_at,meta=excluded.meta,record=excluded.record,etag=excluded.etag,size=excluded.size', id, value.savedAt, metaJson, record, etag, size);
        return json({ savedAt: value.savedAt, etag }, 201, { ETag: `"${etag}"` });
      }
    }
    if (request.method === 'GET' && path === '/portraits') {
      const rows = this.ctx.storage.sql.exec('SELECT key,size,updated_at FROM portraits ORDER BY updated_at DESC').toArray() as Array<{ key: string; size: number; updated_at: number }>;
      const etag = `W/"${rows.map(r => `${r.key}:${r.updated_at}:${r.size}`).join(',')}"`;
      if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'private, no-cache' } });
      return json(rows.map(r => ({ key: r.key, size: r.size, updatedAt: r.updated_at })), 200, { ETag: etag, 'Cache-Control': 'private, no-cache' });
    }
    const portrait = path.match(/^\/portraits\/([A-Za-z0-9_-]{1,80})$/);
    if (portrait) {
      const key = portrait[1], row = this.ctx.storage.sql.exec('SELECT data,size FROM portraits WHERE key=?', key).toArray()[0] as any;
      if (request.method === 'GET') return row ? new Response(row.data, { headers: { 'content-type': 'text/plain; charset=utf-8', 'content-length': String(row.size) } }) : json({ error: 'not_found' }, 404);
      if (request.method === 'DELETE') { if (!this.writeAllowed()) return json({ error: 'rate_limited' }, 429); this.ctx.storage.sql.exec('DELETE FROM portraits WHERE key=?', key); return new Response(null, { status: 204 }); }
      if (request.method === 'PUT') {
        const data = await readLimited(request, PORTRAIT_MAX);
        if (data === null) return json({ error: 'limit' }, 413);
        const size = bytes(data);
        if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) return json({ error: 'invalid' }, 400);
        if (!this.writeAllowed()) return json({ error: 'rate_limited' }, 429);
        if (!row && Number(this.ctx.storage.sql.exec('SELECT COUNT(*) n FROM portraits').toArray()[0].n) >= PORTRAITS) return json({ error: 'limit' }, 409);
        const total = Number(this.ctx.storage.sql.exec('SELECT COALESCE(SUM(size),0) n FROM saves').toArray()[0].n) + Number(this.ctx.storage.sql.exec('SELECT COALESCE(SUM(size),0) n FROM portraits').toArray()[0].n) - Number(row?.size ?? 0);
        if (total + size > QUOTA) return json({ error: 'quota' }, 413);
        const updatedAt = Date.now();
        this.ctx.storage.sql.exec('INSERT INTO portraits(key,data,size,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,size=excluded.size,updated_at=excluded.updated_at', key, data, size, updatedAt);
        return new Response(null, { status: 204 });
      }
    }
    return json({ error: 'not_found' }, 404);
  }
}
async function hash(s: string) { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join(''); }
