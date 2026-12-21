import { AppState } from 'react-native';
import { create } from 'zustand';

import { supabase } from '@/lib/supabase';
import { moveGoalTasksToSteps } from './actions';
import { currentUserId, endSession, useAuth } from './auth';
import { TABLES, useData, type Habit, type TableName } from './data';
import { useFocus } from './focus';
import { useSettings } from './settings';

/**
 * Sync engine: push dirty local rows, then (now and then) pull rows changed on the server since the
 * last cursor. Conflicts resolve by last-write-wins on `updated_at`, enforced both here and by a
 * trigger in the database. Habit ticks are the exception: they're merged day by day.
 */

type Status = 'idle' | 'syncing' | 'error' | 'offline';

export const useSync = create<{ status: Status; lastSyncedAt: string | null; error: string | null }>(
  () => ({ status: 'idle', lastSyncedAt: null, error: null }),
);

const PAGE = 1000;
const CHUNK = 500;
/** Coming back to the app only checks for changes from other devices if the last check is older than this. */
const FRESH_MS = 60_000;

/**
 * Tables added after launch. Until their migration has run on the server they're skipped instead of
 * failing the whole sync; their rows stay local (and marked dirty) and go up as soon as the table exists.
 */
const OPTIONAL: TableName[] = ['days'];

interface ApiError {
  code?: string;
  message: string;
}
const isMissingTable = (table: TableName, error: ApiError) =>
  OPTIONAL.includes(table) && (error.code === 'PGRST205' || error.code === '42P01' || /could not find the table/i.test(error.message));

/**
 * Columns added after launch, same idea: until their migration has run, rows go up without them. Those
 * rows stay dirty (and `mergeRemote` keeps this device's value), so the columns follow once they exist.
 */
const NEW_COLUMNS: Partial<Record<TableName, string[]>> = { habits: ['schedule'], notes: ['edited_at'] };
const missingColumn = (table: TableName, error: ApiError | null) =>
  error?.code === 'PGRST204' ? NEW_COLUMNS[table]?.find((col) => error.message.includes(`'${col}'`)) : undefined;

/** Send rows, leaving out new columns the server doesn't have yet (`partial` = some were left out). */
async function withoutMissing<B extends object, T extends { error: ApiError | null }>(table: TableName, rows: B[], send: (body: B[]) => PromiseLike<T>): Promise<T & { partial: boolean }> {
  let body = rows;
  for (;;) {
    const res = await send(body);
    const missing = missingColumn(table, res.error);
    if (!missing || body.every((r) => !(missing in r))) return { ...res, partial: body !== rows };
    body = body.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== missing)) as B);
  }
}

/** Network down, server trouble, too many requests or a login that ran out: nothing wrong with the rows, try later. */
const isTemporary = (status: number) => status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;

/** The server's tables are older than the app (missing table or column), so no row of this table will be accepted. */
const isOldSchema = (error: ApiError) => ['PGRST204', 'PGRST205', '42P01', '42703'].includes(error.code ?? '');

/** Rows the server refused, by dirty key. They stay on the device and are skipped until edited or retried by hand. */
const refused = new Map<string, { updated_at: string; message: string }>();

let current: Promise<void> | null = null;
let queued: Promise<void> | null = null;
let wantPull = false;
let lastPull = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Dirty rows worth sending (all but the refused ones), by table. */
function pending(): Partial<Record<TableName, string[]>> {
  const s = useData.getState();
  const out: Partial<Record<TableName, string[]>> = {};
  for (const key of Object.keys(s.dirty)) {
    const [table, id] = key.split(':') as [TableName, string];
    const row = s[table]?.[id];
    if (row && refused.get(key)?.updated_at !== row.updated_at) (out[table] ??= []).push(id);
  }
  return out;
}

const hasPending = () => Object.keys(pending()).length > 0;

export function scheduleSync(delay = 1200, pull = false) {
  if (pull) wantPull = true;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(false), delay);
}

/**
 * Send local changes; with `pull`, also fetch what changed on other devices.
 * Resolves when everything asked for up to now has been tried. One sync runs at a time.
 */
export function syncNow(pull = true): Promise<void> {
  if (pull) wantPull = true;
  if (!current) {
    current = run().finally(() => {
      current = null;
    });
    return current;
  }
  queued ??= current.then(() => {
    queued = null;
    return syncNow(false);
  });
  return queued;
}

/** Sync everything, giving refused rows another try. */
export function syncAll() {
  refused.clear();
  return syncNow(true);
}

/** Thrown when you sign out (or switch account) while a sync is on its way: its results no longer belong here. */
class Stopped extends Error {}

interface Run {
  /** Call after every request, before touching the store. */
  check: () => void;
  /** The server had something newer than what we sent. */
  stale: boolean;
  problem: string | null;
}

async function run(): Promise<void> {
  const userId = currentUserId();
  if (!userId || useData.getState().ownerId !== userId) return;
  if (!wantPull && !hasPending()) return;
  let pull = wantPull;
  wantPull = false;
  useSync.setState({ status: 'syncing' });
  const r: Run = {
    check: () => {
      if (currentUserId() !== userId || useData.getState().ownerId !== userId) throw new Stopped();
    },
    stale: false,
    problem: null,
  };
  try {
    // Without a valid login, requests would go out as "nobody" and come back empty as if all was well.
    const { data } = await supabase.auth.getSession();
    r.check();
    if (data.session?.user.id !== userId) throw new Error('Offline: the login could not be renewed.');
    await push(userId, r);
    pull ||= r.stale;
    if (pull) {
      await pullAll(r);
      lastPull = Date.now();
      moveGoalTasksToSteps();
    }
    const problem = r.problem ?? refusedMessage();
    useSync.setState(problem ? { status: 'error', error: problem } : { status: 'idle', error: null, lastSyncedAt: new Date().toISOString() });
  } catch (e) {
    if (e instanceof Stopped) {
      useSync.setState({ status: 'idle', error: null });
      return;
    }
    if (pull) wantPull = true;
    const msg = e instanceof Error ? e.message : String(e);
    const offline = /network|fetch|timed? ?out|offline/i.test(msg);
    useSync.setState({ status: offline ? 'offline' : 'error', error: msg });
  }
}

const NAMES: Record<TableName, string> = { goals: 'goal', tasks: 'task', blocks: 'time block', notes: 'note', habits: 'habit', days: 'day rating' };

/** What to tell the user about rows the server refused (null = none left). */
function refusedMessage(): string | null {
  const s = useData.getState();
  const left = [...refused].filter(([key, v]) => {
    const [table, id] = key.split(':') as [TableName, string];
    return s.dirty[key] && s[table][id]?.updated_at === v.updated_at;
  });
  if (!left.length) return null;
  const [key, { message }] = left[0];
  const [table, id] = key.split(':') as [TableName, string];
  const row = s[table][id] as { title?: string };
  const what = `The ${NAMES[table]}${row.title ? ` “${row.title.slice(0, 40)}”` : ''}`;
  const more = left.length > 1 ? ` and ${left.length - 1} more` : '';
  return `${what}${more} can't be backed up; everything else is. (${message})`;
}

type Row = { id: string; updated_at: string };

/**
 * Send rows with `send`. If the server refuses a batch, split it until the row(s) it doesn't like are
 * found, so one bad row never holds up the rest. Returns false when the whole table can't be synced now.
 */
async function sendRows<R extends Row>(
  table: TableName,
  rows: R[],
  r: Run,
  send: (rows: R[]) => PromiseLike<{ error: ApiError | null; status: number }>,
): Promise<boolean> {
  const { error, status } = await send(rows);
  r.check();
  if (!error) return true;
  if (isTemporary(status)) throw new Error(error.message);
  if (isMissingTable(table, error)) return false;
  if (isOldSchema(error)) {
    r.problem ??= error.message;
    return false;
  }
  if (rows.length === 1) {
    refused.set(`${table}:${rows[0].id}`, { updated_at: rows[0].updated_at, message: error.message });
    return true;
  }
  const mid = Math.ceil(rows.length / 2);
  return (await sendRows(table, rows.slice(0, mid), r, send)) && (await sendRows(table, rows.slice(mid), r, send));
}

const chunks = <T>(list: T[]): T[][] => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

async function push(userId: string, r: Run) {
  const todo = pending();
  for (const table of TABLES) {
    const ids = todo[table];
    if (!ids) continue;
    if (table === 'habits') {
      await pushHabits(ids, userId, r);
      continue;
    }
    const s = useData.getState();
    const rows: Row[] = ids.map((id) => s[table][id]).filter(Boolean);
    for (const chunk of chunks(rows)) {
      const ok = await sendRows(table, chunk, r, async (part) => {
        const res = await withoutMissing(table, part.map((x) => ({ ...x, user_id: userId })), (body) =>
          supabase.from(table).upsert(body, { onConflict: 'id' }).select('id'),
        );
        r.check();
        if (!res.error) {
          // Rows that don't come back were older than the server's version: fetch that one.
          if ((res.data?.length ?? 0) < part.length) r.stale = true;
          if (!res.partial) useData.getState().markClean(table, part);
        }
        return res;
      });
      if (!ok) break;
    }
  }
}

/**
 * Habits keep all their ticks in one row, so last-write-wins would lose a day ticked on another device.
 * A habit is only written over the version we last saw; if the server has a newer one, that is fetched,
 * merged day by day (see mergeRemote) and sent again.
 */
async function pushHabits(ids: string[], userId: string, r: Run) {
  let todo = ids;
  for (let attempt = 0; attempt < 4 && todo.length; attempt++) {
    const { habits, habitBase } = useData.getState();
    const conflicts: string[] = [];
    const accept = (sent: Habit[], got: { id: string; server_updated_at: string }[], partial: boolean) => {
      const revs = new Map(got.map((x) => [x.id, x.server_updated_at]));
      useData.getState().habitsPushed(
        sent.flatMap((h) => (revs.has(h.id) ? [{ id: h.id, updated_at: h.updated_at, checks: h.checks ?? [], rev: String(revs.get(h.id)) }] : [])),
        partial,
      );
      for (const h of sent) if (!revs.has(h.id)) conflicts.push(h.id);
    };

    const rows = todo.map((id) => habits[id]).filter(Boolean);
    const fresh = rows.filter((h) => !habitBase[h.id]);
    for (const chunk of chunks(fresh)) {
      const ok = await sendRows('habits', chunk, r, async (part) => {
        const res = await withoutMissing('habits', part.map((x) => ({ ...x, user_id: userId })), (body) =>
          supabase.from('habits').upsert(body, { onConflict: 'id', ignoreDuplicates: true }).select('id,server_updated_at'),
        );
        r.check();
        if (!res.error) accept(part, res.data ?? [], res.partial);
        return res;
      });
      if (!ok) return;
    }
    for (const habit of rows.filter((h) => habitBase[h.id])) {
      const { rev } = habitBase[habit.id];
      if (!rev) {
        conflicts.push(habit.id);
        continue;
      }
      const ok = await sendRows('habits', [habit], r, async ([h]) => {
        const { id, ...fields } = h;
        const res = await withoutMissing('habits', [fields], ([body]) =>
          supabase.from('habits').update(body).eq('id', id).eq('server_updated_at', rev).select('id,server_updated_at'),
        );
        r.check();
        if (!res.error) accept([h], res.data ?? [], res.partial);
        return res;
      });
      if (!ok) return;
    }

    if (!conflicts.length) return;
    // 100 ids at a time keeps the address of the request short enough.
    const found = new Set<string>();
    for (let i = 0; i < conflicts.length; i += 100) {
      const { data, error } = await supabase.from('habits').select('*').in('id', conflicts.slice(i, i + 100));
      r.check();
      if (error) throw new Error(error.message);
      useData.getState().mergeRemote('habits', data);
      for (const row of data) found.add(row.id);
    }
    const gone = conflicts.filter((id) => !found.has(id));
    for (const id of gone) {
      const h = useData.getState().habits[id];
      if (!habitBase[id] && h) refused.set(`habits:${id}`, { updated_at: h.updated_at, message: 'this id is already in use' });
    }
    useData.getState().forgetHabitBase(gone);
    const { dirty } = useData.getState();
    todo = conflicts.filter((id) => dirty[`habits:${id}`] && (found.has(id) || habitBase[id]));
  }
}

async function pullAll(r: Run) {
  for (const table of TABLES) {
    for (let page = 0; page < 100; page++) {
      const cursor = useData.getState().cursors[table];
      let q = supabase
        .from(table)
        .select('*')
        .order('server_updated_at', { ascending: true })
        .limit(PAGE);
      if (cursor) q = q.gt('server_updated_at', cursor);
      const { data, error } = await q;
      r.check();
      if (error && isMissingTable(table, error)) break;
      if (error) throw new Error(error.message);
      if (!data?.length) break;
      useData.getState().mergeRemote(table, data);
      useData.getState().setCursor(table, String(data[data.length - 1].server_updated_at));
      if (data.length < PAGE) break;
    }
  }
}

/** Attach local data to the signed-in account (adopt guest data or reset for a different user). */
function bindOwner() {
  const userId = currentUserId();
  const d = useData.getState();
  if (!userId || !d.hydrated) return;
  if (d.ownerId !== userId) {
    if (d.ownerId === null) d.adopt(userId);
    else d.resetFor(userId);
  }
  scheduleSync(0, true);
}

let started = false;

/** Call once, after the data store has hydrated and auth is ready. */
export function startSync() {
  if (started) return;
  started = true;
  moveGoalTasksToSteps();
  useAuth.subscribe((s, prev) => {
    if (s.session?.user.id !== prev.session?.user.id) bindOwner();
    // A renewed login means the connection is back.
    else if (s.session?.access_token !== prev.session?.access_token && ['offline', 'error'].includes(useSync.getState().status)) scheduleSync(0, true);
  });
  useData.subscribe((s, prev) => {
    if (s.dirty !== prev.dirty && hasPending()) scheduleSync();
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') scheduleSync(150, Date.now() - lastPull > FRESH_MS);
  });
  setInterval(() => {
    if (AppState.currentState === 'active') scheduleSync(0, true);
  }, 5 * 60 * 1000);
  bindOwner();
}

/** Changes that exist only on this device. */
export const unsyncedCount = () => Object.keys(useData.getState().dirty).length;

/**
 * Back up, then sign out and clear this device. If some changes can't be backed up (offline, say),
 * nothing happens and it returns 'unsynced'; call again with `discard` once the user agreed to lose them.
 */
export async function signOut({ discard = false } = {}): Promise<'done' | 'unsynced'> {
  if (!discard) {
    await Promise.race([syncAll(), new Promise((res) => setTimeout(res, 10_000))]);
    if (unsyncedCount()) return 'unsynced';
  }
  await endSession();
  useData.getState().resetFor(null);
  useSettings.getState().set({ guest: false });
  return 'done';
}

/** Back to the sign-in screen from offline mode. The data stays on the device and joins whichever account you sign in to. */
export function exitGuest() {
  useSettings.getState().set({ guest: false });
}

/** Permanently delete the account with everything in it, on the server and on this device. Throws if the server didn't do it. */
export async function deleteAccount() {
  const { error } = await supabase.rpc('delete_account');
  if (error) throw new Error(error.code === 'PGRST202' ? 'Deleting accounts is not set up on the server yet.' : error.message);
  await endSession();
  useData.getState().resetFor(null);
  useFocus.getState().clearHistory();
  useSettings.getState().set({ guest: false, name: '', customMantra: '' });
}
