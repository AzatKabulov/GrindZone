import { addDays, startOfWeek, weekdayIndex } from '@/lib/date';
import type { Habit } from './data';
import { habitBest, habitsInOrder, habitStart, habitStreak, isOptional, isScheduled } from './habits';

/**
 * Habit analytics. Rates = days done / days possible, from the day a habit started, never counting the
 * future. A day is possible when the habit was on that day (see store/habits.ts), or when you did it
 * anyway on a day off, so extra days can only help.
 * Today only counts once it's checked — the day isn't over, so an unchecked today isn't a miss yet.
 * "Not important" habits are left out of every total (weekly, trend, weekday); they only have their own numbers.
 */

export interface Rate {
  done: number;
  possible: number;
  /** done / possible, or null when nothing was possible. */
  rate: number | null;
}

export interface WeekStat extends Rate {
  /** Monday of the week (YYYY-MM-DD). */
  start: string;
}

export interface HabitStat {
  habit: Habit;
  week: Rate;
  last4: Rate;
  prev4: Rate;
  streak: number;
  best: number;
}

const rate = (done: number, possible: number): Rate => ({ done, possible, rate: possible ? done / possible : null });

/** Calls `fn` for every day between from and to (inclusive) that counts for this habit. */
function eachCountedDay(h: Habit, from: string, to: string, today: string, fn: (day: string, done: boolean) => void) {
  const checks = new Set(h.checks ?? []);
  const start = habitStart(h);
  const last = to < today ? to : today;
  for (let d = from > start ? from : start; d <= last; d = addDays(d, 1)) {
    const done = checks.has(d);
    if (done || (d < today && isScheduled(h, d))) fn(d, done);
  }
}

/** Days done / possible for one habit between from and to (inclusive), capped at today. */
export function habitRate(h: Habit, from: string, to: string, today: string): Rate {
  let done = 0;
  let possible = 0;
  eachCountedDay(h, from, to, today, (_day, on) => {
    possible++;
    if (on) done++;
  });
  return rate(done, possible);
}

/** Several habits (or weeks) added up. */
export function sumRates(list: Rate[]): Rate {
  let done = 0;
  let possible = 0;
  for (const r of list) {
    done += r.done;
    possible += r.possible;
  }
  return rate(done, possible);
}

export function habitsStats(habitsById: Record<string, Habit>, today: string, weeks = 12) {
  const habits = habitsInOrder(habitsById);
  /** The habits that count towards the totals. */
  const counted = habits.filter((h) => !isOptional(h));
  const monday = startOfWeek(today);

  const weekly: WeekStat[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(monday, -7 * i);
    const r = sumRates(counted.map((h) => habitRate(h, start, addDays(start, 6), today)));
    weekly.push({ start, ...r });
  }

  const thisWeek = weekly[weekly.length - 1];
  const lastWeek = weekly[weekly.length - 2];
  const last4 = sumRates(counted.map((h) => habitRate(h, addDays(monday, -21), today, today)));
  const prev4 = sumRates(counted.map((h) => habitRate(h, addDays(monday, -49), addDays(monday, -22), today)));

  // Monday … Sunday over the whole window
  const from = addDays(monday, -7 * (weeks - 1));
  const weekdays: Rate[] = Array.from({ length: 7 }, () => rate(0, 0));
  for (const h of counted) {
    eachCountedDay(h, from, today, today, (d, on) => {
      const w = weekdays[weekdayIndex(d)];
      w.possible++;
      if (on) w.done++;
    });
  }
  for (const w of weekdays) w.rate = w.possible ? w.done / w.possible : null;

  const perHabit: HabitStat[] = habits.map((h) => ({
    habit: h,
    week: habitRate(h, monday, addDays(monday, 6), today),
    last4: habitRate(h, addDays(monday, -21), today, today),
    prev4: habitRate(h, addDays(monday, -49), addDays(monday, -22), today),
    streak: habitStreak(h, today),
    best: habitBest(h),
  }));

  return { habits, optionalCount: habits.length - counted.length, weekly, thisWeek, lastWeek, last4, prev4, weekdays, perHabit };
}

/** Change in percentage points between two rates (null if either is missing). */
export function deltaPts(now: Rate | undefined, before: Rate | undefined): number | null {
  if (!now || !before || now.rate === null || before.rate === null) return null;
  return Math.round((now.rate - before.rate) * 100);
}
