import { randomUUID } from 'crypto';

type Row = Record<string, unknown> & { id: string; user_id: string; updated_at: string; server_updated_at: string };

/** Columns that can't be null (see supabase/migrations); enough to catch an incomplete row. */
const REQUIRED: Record<string, string[]> = {
  goals: ['title', 'steps'],
  tasks: ['title', 'subtasks', 'emoji'],
  blocks: ['date', 'title'],
  notes: ['title', 'body'],
  habits: ['title', 'checks', 'optional'],
  days: ['date', 'productivity'],
};

/**
 * A small stand-in for Supabase: the requests this app makes, with the database's rules (own rows only,
 * required columns, older versions ignored, all-or-nothing batches). The real client talks to it through `fetch`.
 */
export class FakeServer {
  tables: Record<string, Map<string, Row>> = Object.fromEntries(Object.keys(REQUIRED).map((t) => [t, new Map()]));
  log: string[] = [];
  offline = false;
  /** Columns whose migration hasn't run on this server yet, as `table.column`. */
  missing = new Set<string>();
  /** Runs before a request is answered (to act as "another phone" at a bad moment). */
  before: ((request: string) => void) | null = null;
  private clock = Date.now() * 1000;

  install() {
    globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => this.handle(String(url instanceof Request ? url.url : url), init)) as typeof fetch;
  }

  rows(table: string) {
    return [...this.tables[table].values()];
  }

  /** Microseconds, always going up, in Postgres' own format. */
  private stamp() {
    this.clock += 1;
    const us = String(this.clock % 1_000_000).padStart(6, '0');
    return `${new Date(Math.floor(this.clock / 1000)).toISOString().slice(0, 19)}.${us}+00:00`;
  }

  /** Same as the gz_touch trigger: an older version than the stored one is ignored (returns false). */
  write(table: string, row: Record<string, unknown>) {
    const old = this.tables[table].get(String(row.id));
    if (old && Date.parse(String(row.updated_at)) < Date.parse(old.updated_at)) return false;
    this.tables[table].set(String(row.id), { ...old, ...row, server_updated_at: this.stamp() } as Row);
    return true;
  }

  private async handle(address: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(address);
    const method = init.method ?? 'GET';
    const request = `${method} ${url.pathname.split('/').pop()}`;
    if (this.offline) throw new TypeError('Network request failed');
    this.log.push(request);
    this.before?.(request);
    const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.pathname.startsWith('/auth/')) return json(204);

    const headers = new Headers(init.headers);
    const uid = userOf(headers.get('authorization'));
    if (url.pathname.endsWith('/rpc/delete_account')) {
      if (!uid) return json(401, { code: '42501', message: 'permission denied' });
      for (const t of Object.values(this.tables)) for (const r of [...t.values()]) if (r.user_id === uid) t.delete(r.id);
      return json(204);
    }

    const table = url.pathname.split('/').pop()!;
    const mine = [...this.tables[table].values()].filter((r) => r.user_id === uid);
    const matches = (r: Row) =>
      [...url.searchParams].every(([col, cond]) => {
        const [, op, value] = cond.match(/^(eq|gt|in)\.(.*)$/s) ?? [];
        if (op === 'eq') return String(r[col]) === value;
        if (op === 'gt') return String(r[col]) > value;
        if (op === 'in') return value.slice(1, -1).split(',').includes(String(r[col]));
        return true;
      });

    if (method === 'GET') {
      const found = mine.filter(matches).sort((a, b) => (a.server_updated_at < b.server_updated_at ? -1 : 1));
      const visible = found.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !this.missing.has(`${table}.${k}`))));
      return json(200, visible.slice(0, Number(url.searchParams.get('limit') ?? 1000)));
    }

    const body = JSON.parse(String(init.body));
    if (String(init.body).includes('\\u0000')) return json(400, { code: '22P05', message: 'unsupported Unicode escape sequence' });
    if (!uid) return json(401, { code: '42501', message: 'new row violates row-level security policy' });

    const unknown = Object.keys(Array.isArray(body) ? body[0] : body).find((c) => this.missing.has(`${table}.${c}`));
    if (unknown) return json(400, { code: 'PGRST204', message: `Could not find the '${unknown}' column of '${table}' in the schema cache` });

    if (method === 'PATCH') {
      const hit = mine.filter(matches).filter((r) => this.write(table, { ...body, id: r.id }));
      return json(200, hit.map((r) => this.tables[table].get(r.id)));
    }

    const list = body as Record<string, unknown>[];
    for (const r of list) {
      const missing = REQUIRED[table].find((c) => r[c] === undefined || r[c] === null);
      if (missing) return json(400, { code: '23502', message: `null value in column "${missing}" violates not-null constraint` });
    }
    const keepOld = headers.get('prefer')?.includes('ignore-duplicates');
    const written = list.filter((r) => !(keepOld && this.tables[table].has(String(r.id))) && this.write(table, r));
    return json(201, written.map((r) => this.tables[table].get(String(r.id))));
  }
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

function userOf(authorization: string | null): string | null {
  try {
    return JSON.parse(Buffer.from(authorization!.split('.')[1], 'base64url').toString()).sub ?? null;
  } catch {
    return null;
  }
}

/** A login as it's saved on the phone. `expiresIn` in seconds; negative = expired. */
export function login(userId: string = randomUUID(), expiresIn = 3600) {
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  return {
    access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: userId, exp })}.x`,
    refresh_token: 'refresh',
    expires_at: exp,
    expires_in: expiresIn,
    token_type: 'bearer',
    user: { id: userId, email: 'someone@example.com' },
  };
}
