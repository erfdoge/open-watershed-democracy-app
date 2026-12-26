// The one way to the database. Every rule lives inside it, in the wd schema; this only asks and passes on the answer.
import { Client } from 'pg';
import type { Env } from './settings';
import { No } from './tools';
export class Db {
  private c: Promise<Client> | null = null;
  constructor(private env: Env) {}
  private open() { return this.c ||= (async () => { const c = new Client({ connectionString: this.env.HYPERDRIVE.connectionString, connectionTimeoutMillis: 10000, query_timeout: 20000 }); c.on('error', () => {}); await c.connect(); return c; })(); }
  // One question is one transaction. A question that lost a race for a lock is simply asked again.
  async one(text: string, params: unknown[] = []): Promise<any> {
    for (let i = 0; ; i++) {
      try { const r = await (await this.open()).query(text, params); return r.rows[0] ? Object.values(r.rows[0])[0] : null; } catch (e: any) {
        if (e?.code === 'WD000') { let info = {}; try { info = JSON.parse(e.detail || '{}'); } catch {} throw new No(e.message, info, STATUS[e.message] || 400); }
        if ((e?.code === '40P01' || e?.code === '40001') && i < 4) { await new Promise((r) => setTimeout(r, 30 * 2 ** i * (0.5 + crypto.getRandomValues(new Uint8Array(1))[0] / 255))); continue; }
        console.error('database', String(e?.code || e?.name || 'unknown'), String(e?.routine || ''));         // never what was asked or answered
        throw new No('try_again', {}, 503);
      }
    }
  }
  // The number at the end is always new, so nothing between us and the database can ever hand out an old answer.
  call(name: string, session: string, net: string, body: unknown) { return this.one('select wd.call($1, $2, $3, $4::jsonb), $5::text as fresh', [name, session, net, JSON.stringify(body), crypto.randomUUID()]); }
  async end() { try { if (this.c) await (await this.c).end(); } catch {} }
}
const STATUS: Record<string, number> = { signed_out: 401, stopped: 403, joining: 403, not_yours: 403, admin_code: 403, slow_down: 429, no_such_thing: 404, gone: 404 };
