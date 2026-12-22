import type { Habit } from '@/store/data';
import { daysBeforePause, habitBest, habitDay, habitStreak, isPaused, isScheduled, planFrom, planImportance, planOn } from '@/store/habits';
import { habitRate } from '@/store/habitStats';

const TODAY = '2026-12-22'; // a Tuesday
const FROM = '2026-12-08';
const EVERY = [0, 1, 2, 3, 4, 5, 6];

const habit = (more: Partial<Habit> = {}): Habit => ({
  id: 'h', title: 'IT Study', emoji: '', checks: [FROM], sort_order: 1, optional: false, schedule: [],
  created_at: `${FROM}T12:00:00.000Z`, updated_at: `${FROM}T12:00:00.000Z`, deleted: false, ...more,
});
const setImportance = (h: Habit, optional: boolean, day: string): Habit => ({ ...h, optional, schedule: planImportance(h, optional, day) });
const setDays = (h: Habit, days: number[], day: string): Habit => ({ ...h, schedule: planFrom(h, days, day) });

describe('a "not important" habit', () => {
  test('that becomes important counts from that day on: skipped days are not misses', () => {
    const h = setImportance(habit({ optional: true }), false, TODAY);
    expect(habitRate(h, FROM, TODAY, TODAY)).toEqual({ done: 1, possible: 1, rate: 1 });
    expect(isScheduled(h, '2026-12-15')).toBe(false);
    expect(isScheduled(h, TODAY)).toBe(true);
    expect(habitDay([h], TODAY)).toEqual({ due: 1, done: 0, bonus: 0 });
    // From now on a skipped day is a miss.
    expect(habitRate(h, FROM, '2026-12-24', '2026-12-24')).toMatchObject({ done: 1, possible: 3 });
  });

  test('keeps the misses and the chosen days from before it was "not important"', () => {
    const before = habit({ schedule: [{ from: '', days: [0, 2, 4] }] });
    const h = setImportance(setImportance(before, true, '2026-12-14'), false, TODAY);
    expect(h.schedule).toEqual([
      { from: '', days: [0, 2, 4] },
      { from: '2026-12-14', days: [0, 2, 4], optional: true },
      { from: TODAY, days: [0, 2, 4] },
    ]);
    // Wed 9 and Fri 11 were missed; Tue 8 was done on a day off.
    expect(habitRate(h, FROM, TODAY, TODAY)).toMatchObject({ done: 1, possible: 3 });
  });

  test('switched on and off again the same day changes nothing', () => {
    for (const schedule of [[], [{ from: '', days: [0, 2] }], [{ from: '', days: EVERY }, { from: '2026-12-10', days: [1] }]]) {
      const h = habit({ schedule });
      expect(setImportance(setImportance(h, true, TODAY), false, TODAY)).toEqual(h);
    }
    const isNew = habit({ checks: [], created_at: `${TODAY}T12:00:00.000Z` });
    expect(setImportance(setImportance(isNew, true, TODAY), false, TODAY)).toEqual(isNew);
  });

  test('its days neither add to a streak nor break it', () => {
    const checks = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-15', '2026-12-22'];
    const h = setImportance(setImportance(habit({ checks }), true, '2026-12-11'), false, TODAY);
    expect(habitStreak(h, TODAY)).toBe(4);
    expect(habitBest(h)).toBe(4);
  });

  test('can be paused, made important and resumed', () => {
    const paused = setDays(habit({ optional: true, schedule: [{ from: '', days: [0, 2] }] }), [], '2026-12-15');
    const important = setImportance(paused, false, TODAY);
    expect(isPaused(important, TODAY)).toBe(true);
    // The pause keeps its date ("Paused since …").
    expect(important.schedule[important.schedule.length - 1]).toEqual({ from: '2026-12-15', days: [] });
    const h = setDays(important, daysBeforePause(important), TODAY);
    expect(planOn(h, TODAY)).toEqual([0, 2]);
    expect(habitRate(h, FROM, TODAY, TODAY)).toMatchObject({ done: 1, possible: 1 });
  });

  test('stays "not important" after a pause', () => {
    const paused = setDays(habit({ optional: true }), [], '2026-12-15');
    const h = setImportance(setDays(paused, daysBeforePause(paused), '2026-12-17'), false, TODAY);
    expect(habitRate(h, FROM, TODAY, TODAY)).toMatchObject({ done: 1, possible: 1 });
  });
});
