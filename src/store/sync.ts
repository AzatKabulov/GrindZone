import { AppState } from 'react-native';
import { create } from 'zustand';

import { supabase } from '@/lib/supabase';
import { moveGoalTasksToSteps } from './actions';
import { currentUserId, useAuth } from './auth';
import { TABLES, useData, type TableName } from './data';
import { useSettings } from './settings';

/**
 * Sync engine: push dirty local rows (upsert), then pull rows changed on the server
 * since the last cursor. Conflicts resolve by last-write-wins on `updated_at`,
 * enforced both here and by a trigger in the database.
 */

type Status = 'idle' | 'syncing' | 'error' | 'offline';

export const useSync = create<{ status: Status; lastSyncedAt: string | null; error: string | null }>(
  () => ({ status: 'idle', lastSyncedAt: null, error: null }),
);

const PAGE = 1000;

/**
 * Tables added after launch. Until their migration has run on the server they're skipped instead of
 * failing the whole sync; their rows stay local (and marked dirty) and go up as soon as the table exists.
 */
const OPTIONAL: TableName[] = ['days'];
const isMissingTable = (table: TableName, error: { code?: string; message: string }) =>
  OPTIONAL.includes(table) && (error.code === 'PGRST205' || error.code === '42P01' || /could not find the table|does not exist/i.test(error.message));

/**
 * Columns added after launch, same idea: until their migration has run, rows go up without them. Those
 * rows stay dirty (and `mergeRemote` keeps this device's value), so the columns follow once they exist.
 */
const NEW_COLUMNS: Partial<Record<TableName, string[]>> = { habits: ['schedule'], notes: ['edited_at'] };
const missingColumn = (table: TableName, error: { code?: string; message: string } | null) =>
  error?.code === 'PGRST204' ? NEW_COLUMNS[table]?.find((col) => error.message.includes(`'${col}'`)) : undefined;

/** Upsert rows, leaving out new columns the server doesn't have yet (`partial` = some were left out). */
async function upsert(table: TableName, rows: object[]) {
  let body = rows;
  for (;;) {
    const { error } = await supabase.from(table).upsert(body, { onConflict: 'id' });
    const missing = missingColumn(table, error);
    if (!missing || body.every((r) => !(missing in r))) return { error, partial: body !== rows };
    body = body.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== missing)));
  }
}

let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function scheduleSync(delay = 1200) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export async function syncNow(): Promise<void> {
  const userId = currentUserId();
  if (!userId || useData.getState().ownerId !== userId) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  useSync.setState({ status: 'syncing', error: null });
  try {
    await push(userId);
    await pull();
    moveGoalTasksToSteps();
    useSync.setState({ status: 'idle', lastSyncedAt: new Date().toISOString() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const offline = /network|fetch|timed? ?out|offline/i.test(msg);
    useSync.setState({ status: offline ? 'offline' : 'error', error: msg });
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleSync(300);
    }
  }
}

async function push(userId: string) {
  const byTable: Partial<Record<TableName, string[]>> = {};
  for (const key of Object.keys(useData.getState().dirty)) {
    const [table, id] = key.split(':') as [TableName, string];
    (byTable[table] ??= []).push(id);
  }
  for (const table of TABLES) {
    const ids = byTable[table];
    if (!ids?.length) continue;
    const s = useData.getState();
    const rows = ids
      .map((id) => s[table][id])
      .filter(Boolean)
      .map((r) => ({ ...r, user_id: userId }));
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const { error, partial } = await upsert(table, chunk);
      if (error && isMissingTable(table, error)) break;
      if (error) throw new Error(error.message);
      if (partial) continue;
      useData.getState().markClean(
        table,
        chunk.map((r) => ({ id: r.id, updated_at: r.updated_at })),
      );
    }
  }
}

async function pull() {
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
  scheduleSync(0);
}

let started = false;

/** Call once, after the data store has hydrated and auth is ready. */
export function startSync() {
  if (started) return;
  started = true;
  moveGoalTasksToSteps();
  useAuth.subscribe((s, prev) => {
    if (s.session?.user.id !== prev.session?.user.id) bindOwner();
  });
  useData.subscribe((s, prev) => {
    if (s.dirty !== prev.dirty && Object.keys(s.dirty).length) scheduleSync();
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') scheduleSync(150);
  });
  setInterval(() => {
    if (AppState.currentState === 'active') scheduleSync(0);
  }, 5 * 60 * 1000);
  bindOwner();
}

export async function signOut() {
  await syncNow().catch(() => {});
  await supabase.auth.signOut().catch(() => {});
  useData.getState().resetFor(null);
  useSettings.getState().set({ guest: false });
}
