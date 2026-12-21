import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { BlockCategory, GoalCategory, Priority } from '@/lib/categories';
import { nowIso, todayKey } from '@/lib/date';
import { safeStorage } from './storage';

/**
 * Local-first data store.
 * Everything is written to the device instantly (AsyncStorage) and marked "dirty";
 * the sync engine (sync.ts) pushes dirty rows to Supabase and pulls remote changes.
 * Deletes are soft (tombstones) so they propagate to other devices.
 */

export type TableName = 'goals' | 'tasks' | 'blocks' | 'notes' | 'habits' | 'days';
export const TABLES: TableName[] = ['goals', 'tasks', 'blocks', 'notes', 'habits', 'days'];

interface Base {
  id: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
}

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task extends Base {
  title: string;
  notes: string;
  emoji: string;
  subtasks: Subtask[];
  priority: Priority;
  due_date: string | null;
  goal_id: string | null;
  done: boolean;
  done_at: string | null;
  sort_order: number;
}

/** A step towards a goal. Steps live inside their goal and are not tasks. */
export interface GoalStep {
  id: string;
  title: string;
  done: boolean;
  done_at?: string | null;
}

export interface Goal extends Base {
  title: string;
  why: string;
  category: GoalCategory;
  target_date: string | null;
  status: 'active' | 'achieved' | 'archived';
  achieved_at: string | null;
  sort_order: number;
  steps: GoalStep[];
}

export interface Block extends Base {
  date: string;
  start_min: number;
  end_min: number;
  title: string;
  category: BlockCategory;
  note: string;
  done: boolean;
  done_at: string | null;
}

export interface Note extends Base {
  title: string;
  body: string;
  pinned: boolean;
  /**
   * When the text last changed (`created_at` = when it was written, `updated_at` = any change, pinning
   * included). Older notes have none: read it with `noteEdited`.
   */
  edited_at: string | null;
}

/** From a day on, the weekdays a habit is on (0 = Monday … 6 = Sunday; none = paused). */
export interface HabitPlan {
  /** First day (YYYY-MM-DD) this plan applies to; '' = since the start. */
  from: string;
  days: number[];
  /** The habit was "not important" during this plan, so none of its days can turn into misses. */
  optional?: true;
}

export interface Habit extends Base {
  title: string;
  emoji: string;
  /** Days (YYYY-MM-DD) the habit was done. */
  checks: string[];
  sort_order: number;
  /** "Not important": fine to skip. Left out of every total and percentage; doing it is a bonus. */
  optional: boolean;
  /** Which days it's on, oldest plan first (empty = every day). See store/habits.ts. */
  schedule: HabitPlan[];
}

/** How a day went, in your own words: one row per rated day. */
export interface Day extends Base {
  /** The calendar day (YYYY-MM-DD). */
  date: string;
  /** How productive the day was, 0–100. */
  productivity: number;
}

export interface RowMap {
  goals: Goal;
  tasks: Task;
  blocks: Block;
  notes: Note;
  habits: Habit;
  days: Day;
}

type Fields<K extends TableName> = Omit<RowMap[K], keyof Base>;

const FIELDS: { [K in TableName]: () => Fields<K> } = {
  goals: () => ({
    title: '',
    why: '',
    category: 'mind',
    target_date: null,
    status: 'active',
    achieved_at: null,
    sort_order: 0,
    steps: [],
  }),
  tasks: () => ({
    title: '',
    notes: '',
    emoji: '',
    subtasks: [],
    priority: 2,
    due_date: null,
    goal_id: null,
    done: false,
    done_at: null,
    // Bigger than any order set by dragging, so a new task shows up at the bottom.
    sort_order: Date.now(),
  }),
  blocks: () => ({
    date: todayKey(),
    start_min: 540,
    end_min: 600,
    title: '',
    category: 'deep',
    note: '',
    done: false,
    done_at: null,
  }),
  notes: () => ({ title: '', body: '', pinned: false, edited_at: null }),
  habits: () => ({ title: '', emoji: '', checks: [], sort_order: 0, optional: false, schedule: [] }),
  days: () => ({ date: todayKey(), productivity: 0 }),
};

type TablesState = { [K in TableName]: Record<string, RowMap[K]> };

/** What the server had for a habit when we last heard from it. */
export interface HabitBase {
  checks: string[];
  /** Raw server_updated_at of that version ('' = not known yet). */
  rev: string;
}

interface DataState extends TablesState {
  /** `${table}:${id}` of rows not yet pushed to the server. */
  dirty: Record<string, true>;
  /** Pull cursors (raw server_updated_at of the newest row seen), per table. */
  cursors: Partial<Record<TableName, string>>;
  /** Last known server version of each habit, so ticks made on two devices can be merged day by day. */
  habitBase: Record<string, HabitBase>;
  /** Supabase user id this local data belongs to. null = guest / not signed in yet. */
  ownerId: string | null;
  hydrated: boolean;

  create: <K extends TableName>(table: K, fields?: Partial<Fields<K>>) => RowMap[K];
  createMany: <K extends TableName>(table: K, list: Partial<Fields<K>>[]) => void;
  patch: <K extends TableName>(table: K, id: string, patch: Partial<Fields<K>>) => void;
  remove: (table: TableName, id: string) => void;
  /** Undo a delete. */
  restore: (table: TableName, id: string) => void;

  mergeRemote: (table: TableName, rows: Record<string, unknown>[]) => void;
  markClean: (table: TableName, items: { id: string; updated_at: string }[]) => void;
  setCursor: (table: TableName, cursor: string) => void;
  /** Habits the server accepted: remember that version and mark them clean (not if columns were left out: `partial`). */
  habitsPushed: (items: { id: string; updated_at: string; checks: string[]; rev: string }[], partial: boolean) => void;
  /** Habits the server turned out not to have: send them as new next time. */
  forgetHabitBase: (ids: string[]) => void;
  /** Wipe local data and attach the store to another owner. */
  resetFor: (ownerId: string | null) => void;
  /** Attach guest data to a freshly signed-in account (everything gets uploaded). */
  adopt: (ownerId: string) => void;
}

const emptyTables = (): TablesState => ({ goals: {}, tasks: {}, blocks: {}, notes: {}, habits: {}, days: {} });

/** Server timestamps look like 2026-11-24T14:31:55.79129+00:00 — normalise to JS ISO. */
function normTs(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return v;
  const frac = (m[3] ?? '.000').slice(0, 4).padEnd(4, '0');
  const tz = !m[4] || m[4] === '+00:00' || m[4] === '+0000' ? 'Z' : m[4];
  return `${m[1]}T${m[2]}${frac}${tz}`;
}

const TS_FIELDS = new Set(['created_at', 'updated_at', 'done_at', 'achieved_at', 'edited_at']);

/**
 * Keep only known columns, normalise timestamps. A column the server doesn't have yet (its migration
 * hasn't run) keeps the value from this device; `complete` says whether every column was there.
 */
function fromRemote<K extends TableName>(table: K, row: Record<string, unknown>, local?: RowMap[K]) {
  const out: Record<string, unknown> = { id: row.id, deleted: !!row.deleted };
  const here = (local ?? {}) as Record<string, unknown>;
  const keys = [...Object.keys(FIELDS[table]()), 'created_at', 'updated_at'];
  let complete = true;
  for (const k of keys) {
    if (k in row) out[k] = TS_FIELDS.has(k) ? normTs(row[k]) : row[k];
    else {
      complete = false;
      if (here[k] !== undefined) out[k] = here[k];
    }
  }
  return { row: { ...FIELDS[table](), ...out } as unknown as RowMap[K], complete };
}

/**
 * Ticks from two devices: keep every tick, drop only the days unticked on one side since `base`
 * (the version both sides started from). With no common version, nothing is dropped.
 */
export function mergeChecks(local: string[], remote: string[], base?: string[]): string[] {
  const l = new Set(local);
  const r = new Set(remote);
  const b = new Set(base ?? []);
  return [...new Set([...local, ...remote])].filter((d) => (l.has(d) && r.has(d)) || !b.has(d)).sort();
}

const sameDays = (a: string[], b: string[]) => a.length === b.length && a.every((d) => b.includes(d));

/** An unsent local habit meets a newer server version. Returns the merged row and whether it still has to be sent. */
function mergeHabit(local: Habit, remote: Habit, base?: HabitBase): { row: Habit; dirty: boolean } {
  const localChecks = local.checks ?? [];
  const checks = mergeChecks(localChecks, remote.checks ?? [], base?.checks);
  const localTime = ms(local.updated_at);
  const remoteTime = ms(remote.updated_at);
  if (localTime > remoteTime) {
    // The other fields are newer here.
    if (sameDays(checks, localChecks)) return { row: local, dirty: true };
    return { row: { ...local, checks, updated_at: new Date(Math.max(Date.now(), localTime + 1)).toISOString() }, dirty: true };
  }
  if (sameDays(checks, remote.checks ?? [])) return { row: remote, dirty: false };
  return { row: { ...remote, checks, updated_at: new Date(Math.max(Date.now(), remoteTime + 1)).toISOString() }, dirty: true };
}

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

export const uuid = () => Crypto.randomUUID();

const disk = safeStorage('gz-data');

export const useData = create<DataState>()(
  persist(
    (set, get) => ({
      ...emptyTables(),
      dirty: {},
      cursors: {},
      habitBase: {},
      ownerId: null,
      hydrated: false,

      create: (table, fields) => {
        const now = nowIso();
        const row = {
          ...FIELDS[table](),
          ...fields,
          id: uuid(),
          created_at: now,
          updated_at: now,
          deleted: false,
        } as RowMap[typeof table];
        set((s) => ({
          [table]: { ...s[table], [row.id]: row },
          dirty: { ...s.dirty, [`${table}:${row.id}`]: true },
        }) as Partial<DataState>);
        return row;
      },

      createMany: (table, list) => {
        if (!list.length) return;
        const now = nowIso();
        set((s) => {
          const next = { ...s[table] } as Record<string, unknown>;
          const dirty = { ...s.dirty };
          for (const fields of list) {
            const row = {
              ...FIELDS[table](),
              ...fields,
              id: uuid(),
              created_at: now,
              updated_at: now,
              deleted: false,
            };
            next[row.id] = row;
            dirty[`${table}:${row.id}`] = true;
          }
          return { [table]: next, dirty } as Partial<DataState>;
        });
      },

      patch: (table, id, patch) => {
        const cur = get()[table][id];
        if (!cur) return;
        // Guarantee updated_at strictly increases (last-write-wins relies on it).
        const now = Math.max(Date.now(), ms(cur.updated_at) + 1);
        const row = { ...cur, ...patch, updated_at: new Date(now).toISOString() };
        set((s) => ({
          [table]: { ...s[table], [id]: row },
          dirty: { ...s.dirty, [`${table}:${id}`]: true },
        }) as Partial<DataState>);
      },

      remove: (table, id) => {
        const cur = get()[table][id];
        if (!cur) return;
        const now = Math.max(Date.now(), ms(cur.updated_at) + 1);
        set((s) => ({
          [table]: {
            ...s[table],
            [id]: { ...cur, deleted: true, updated_at: new Date(now).toISOString() },
          },
          dirty: { ...s.dirty, [`${table}:${id}`]: true },
        }) as Partial<DataState>);
      },

      restore: (table, id) => {
        const cur = get()[table][id];
        if (!cur || !cur.deleted) return;
        const now = Math.max(Date.now(), ms(cur.updated_at) + 1);
        set((s) => ({
          [table]: {
            ...s[table],
            [id]: { ...cur, deleted: false, updated_at: new Date(now).toISOString() },
          },
          dirty: { ...s.dirty, [`${table}:${id}`]: true },
        }) as Partial<DataState>);
      },

      mergeRemote: (table, rows) => {
        if (!rows.length) return;
        set((s) => {
          const next = { ...s[table] } as Record<string, RowMap[TableName]>;
          const dirty = { ...s.dirty };
          const habitBase = table === 'habits' ? { ...s.habitBase } : s.habitBase;
          let cleaned = false;
          for (const raw of rows) {
            const local = next[String(raw.id)];
            const { row: remote, complete } = fromRemote(table, raw, local);
            const key = `${table}:${remote.id}`;
            if (table === 'habits') {
              const r = remote as Habit;
              const base = habitBase[r.id];
              habitBase[r.id] = { checks: r.checks ?? [], rev: String(raw.server_updated_at ?? '') };
              if (local && dirty[key]) {
                const merged = mergeHabit(local as Habit, r, base);
                next[r.id] = merged.row;
                if (!merged.dirty && complete) {
                  delete dirty[key];
                  cleaned = true;
                }
                continue;
              }
            }
            if (local && dirty[key] && ms(local.updated_at) > ms(remote.updated_at)) continue;
            next[remote.id] = remote;
            // Columns the server can't store yet still have to go up later, so the row stays dirty.
            if (complete && dirty[key]) {
              delete dirty[key];
              cleaned = true;
            }
          }
          // Same `dirty` object when nothing changed: a new one would schedule another sync (see startSync).
          return { [table]: next, habitBase, ...(cleaned ? { dirty } : null) } as Partial<DataState>;
        });
      },

      markClean: (table, items) => {
        set((s) => {
          const dirty = { ...s.dirty };
          for (const { id, updated_at } of items) {
            if (s[table][id]?.updated_at === updated_at) delete dirty[`${table}:${id}`];
          }
          return { dirty };
        });
      },

      setCursor: (table, cursor) => set((s) => ({ cursors: { ...s.cursors, [table]: cursor } })),

      habitsPushed: (items, partial) =>
        set((s) => {
          const dirty = partial ? s.dirty : { ...s.dirty };
          const habitBase = { ...s.habitBase };
          for (const { id, updated_at, checks, rev } of items) {
            habitBase[id] = { checks, rev };
            if (!partial && s.habits[id]?.updated_at === updated_at) delete dirty[`habits:${id}`];
          }
          return { dirty, habitBase };
        }),

      forgetHabitBase: (ids) =>
        set((s) => {
          const habitBase = { ...s.habitBase };
          for (const id of ids) delete habitBase[id];
          return { habitBase };
        }),

      resetFor: (ownerId) => set({ ...emptyTables(), dirty: {}, cursors: {}, habitBase: {}, ownerId }),

      adopt: (ownerId) =>
        set((s) => {
          const dirty: Record<string, true> = {};
          for (const t of TABLES) for (const id of Object.keys(s[t])) dirty[`${t}:${id}`] = true;
          return { ownerId, dirty, cursors: {}, habitBase: {} };
        }),
    }),
    {
      name: 'gz-data',
      version: 6,
      // v2: tasks gained `emoji` and `subtasks`; habits table added.
      // v3: goals gained `steps` (moving old goal-linked tasks into them happens in moveGoalTasksToSteps).
      // v4: days table added (productivity rating per day).
      // v5: habits gained `schedule` (which days), notes gained `edited_at`.
      // v6: every row gets the fields it's missing (habits made before `optional` existed were rejected by
      // the server); habitBase added. Habits are pulled once more to learn their server version.
      migrate: (persisted, version) => {
        const st = (persisted ?? {}) as Partial<DataState>;
        const tables = emptyTables() as Record<TableName, Record<string, unknown>>;
        for (const t of TABLES) {
          for (const [id, row] of Object.entries(st[t] ?? {})) tables[t][id] = { ...FIELDS[t](), ...row };
        }
        const next = { ...st, ...(tables as TablesState), habitBase: st.habitBase ?? {} };
        if (version < 6) {
          next.cursors = { ...st.cursors };
          delete next.cursors.habits;
          for (const h of Object.values(next.habits)) {
            if (!st.dirty?.[`habits:${h.id}`]) next.habitBase[h.id] = { checks: h.checks ?? [], rev: '' };
          }
        }
        return next as DataState;
      },
      storage: createJSONStorage(() => disk.storage),
      partialize: (s) => ({
        goals: s.goals,
        tasks: s.tasks,
        blocks: s.blocks,
        notes: s.notes,
        habits: s.habits,
        days: s.days,
        dirty: s.dirty,
        cursors: s.cursors,
        habitBase: s.habitBase,
        ownerId: s.ownerId,
      }),
      onRehydrateStorage: () => (_state, error) => {
        if (disk.settle(error)) useData.setState({ hydrated: true });
      },
    },
  ),
);
