import { addDays, isoToKey, weekdayIndex } from '@/lib/date';
import type { Habit, HabitPlan } from './data';
import { alive } from './selectors';

/**
 * The rules of a habit: which days it's on, when it counts, its streak.
 *
 *   on a chosen day    → counts: done, or a miss once the day is over
 *   on a day off       → never a miss and never breaks a streak; doing it anyway still counts for you
 *   optional           → left out of every total and percentage; doing it is a bonus
 *   paused             → every day is a day off until you resume, so the streak waits for you
 *
 * Changing the days (or pausing) only counts from that day on: the past keeps the plan it had, so old
 * days never turn into misses.
 */

/** Monday (0) … Sunday (6). */
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAYS = [0, 1, 2, 3, 4];
export const WEEKENDS = [5, 6];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Habits in your own order (drag to change it). Every screen lists them this way. */
export function habitsInOrder(habits: Record<string, Habit>): Habit[] {
  return alive(habits).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
}

/** Optional habits are left out of every total and percentage (and have no streak to protect). */
export const isOptional = (h: Habit): boolean => h.optional === true;

export const isDoneOn = (h: Habit, day: string): boolean => (h.checks ?? []).includes(day);

/** The day a habit started: the day it was created, or its first check if that's earlier. */
export function habitStart(h: Habit): string {
  let start = isoToKey(h.created_at) ?? '9999-12-31';
  for (const d of h.checks ?? []) if (d < start) start = d;
  return start;
}

/* ───────────────────────────── Which days ───────────────────────────── */

/** The weekdays the habit was on, on that day (none = paused). */
export function planOn(h: Habit, day: string): number[] {
  let days = EVERY_DAY;
  for (const p of h.schedule ?? []) if (p.from <= day) days = p.days;
  return days;
}

export const isScheduled = (h: Habit, day: string): boolean => planOn(h, day).includes(weekdayIndex(day));

export const isPaused = (h: Habit, today: string): boolean => planOn(h, today).length === 0;

/** Is it on your list that day? (An optional habit has no fixed days: it's there unless paused.) */
export const isOnList = (h: Habit, day: string): boolean => (isOptional(h) ? !isPaused(h, day) : isScheduled(h, day));

/** The days a paused habit goes back to when you resume it. */
export function daysBeforePause(h: Habit): number[] {
  const last = (h.schedule ?? []).filter((p) => p.days.length).pop();
  return last?.days ?? EVERY_DAY;
}

const sameDays = (a: number[], b: number[]) => a.length === b.length && a.every((d, i) => d === b[i]);

/** The habit's plan after switching to `days` from today on. A habit that starts today has no past to keep. */
export function planFrom(h: Habit, days: number[], today: string): HabitPlan[] {
  const next = [...days].sort((a, b) => a - b);
  const startsToday = habitStart(h) >= today;
  // Pausing keeps the plan before it, even one made today: that's what resuming goes back to.
  if (!next.length) return [...(h.schedule ?? []), { from: startsToday ? '' : today, days: next }];
  if (startsToday) return sameDays(next, EVERY_DAY) ? [] : [{ from: '', days: next }];
  const past = (h.schedule ?? []).filter((p) => p.from < today);
  const current = past[past.length - 1]?.days ?? EVERY_DAY;
  return sameDays(next, current) ? past : [...past, { from: today, days: next }];
}

/** 'Every day' / 'Weekdays' / 'Mon, Wed, Fri' / 'Daily except Sun' / 'Paused' */
export function daysLabel(days: number[]): string {
  if (!days.length) return 'Paused';
  if (sameDays(days, EVERY_DAY)) return 'Every day';
  if (sameDays(days, WEEKDAYS)) return 'Weekdays';
  if (sameDays(days, WEEKENDS)) return 'Weekends';
  if (days.length === 6) return `Daily except ${DAY_NAMES[EVERY_DAY.findIndex((d) => !days.includes(d))]}`;
  return days.map((d) => DAY_NAMES[d]).join(', ');
}

/* ───────────────────────────── Streaks ───────────────────────────── */

/** Times done in a row. Days off don't break it, and neither does today: the day isn't over. */
export function habitStreak(h: Habit, today: string): number {
  const checks = new Set(h.checks ?? []);
  if (!checks.size) return 0;
  const start = habitStart(h);
  let n = 0;
  for (let d = today; d >= start; d = addDays(d, -1)) {
    if (checks.has(d)) n++;
    else if (d !== today && isScheduled(h, d)) break;
  }
  return n;
}

export function habitBest(h: Habit): number {
  const checks = new Set(h.checks ?? []);
  const sorted = [...checks].sort();
  let best = 0;
  let run = 0;
  for (let d = sorted[0]; d && d <= sorted[sorted.length - 1]; d = addDays(d, 1)) {
    if (checks.has(d)) best = Math.max(best, ++run);
    else if (isScheduled(h, d)) run = 0;
  }
  return best;
}

/* ───────────────────────────── One day ───────────────────────────── */

/** How a day's habits went: the ones that counted that day, how many got done, and the extras. */
export function habitDay(habits: Habit[], day: string) {
  let due = 0;
  let done = 0;
  let bonus = 0;
  for (const h of habits) {
    const on = isDoneOn(h, day);
    if (!isOptional(h) && isScheduled(h, day) && habitStart(h) <= day) {
      due++;
      if (on) done++;
    } else if (on) bonus++;
  }
  return { due, done, bonus };
}
