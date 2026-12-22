import { router } from 'expo-router';

import { todayKey } from '@/lib/date';
import { deleteHabit, pauseHabit, resumeHabit, toggleHabit } from '@/store/actions';
import type { Habit } from '@/store/data';
import { daysLabel, habitBest, habitStreak, isDoneOn, isOptional, isPaused, planOn } from '@/store/habits';
import { useMenu, type MenuAction } from '@/store/menu';

/** Press-and-hold menu for a habit: check it off, edit, pause or delete it without opening it. */
export function openHabitMenu(habit: Habit) {
  const today = todayKey();
  const paused = isPaused(habit, today);
  const optional = isOptional(habit);
  const done = isDoneOn(habit, today);
  const check: MenuAction = {
    label: done ? 'Not done today' : 'Done today',
    icon: done ? 'refresh' : 'checkmark-circle-outline',
    run: () => toggleHabit(habit.id, today),
  };
  useMenu.getState().open({
    kicker: (paused ? 'Paused' : optional ? 'Not important' : daysLabel(planOn(habit, today))).toUpperCase(),
    title: `${habit.emoji ? `${habit.emoji} ` : ''}${habit.title || 'Untitled habit'}`,
    subtitle: optional ? `Done ${habit.checks?.length ?? 0} times` : `${habitStreak(habit, today)}-day streak · best ${habitBest(habit)}`,
    actions: [
      ...(paused ? [] : [check]),
      { label: 'Edit', icon: 'create-outline', run: () => router.push({ pathname: '/habit/[id]', params: { id: habit.id } }) },
      paused
        ? { label: 'Resume', icon: 'play-outline', run: () => resumeHabit(habit.id) }
        : { label: 'Pause', icon: 'pause-outline', run: () => pauseHabit(habit.id) },
      { label: 'Delete', icon: 'trash-outline', danger: true, run: () => deleteHabit(habit.id) },
    ],
  });
}
