import { router } from 'expo-router';
import { Fragment, useMemo } from 'react';
import { ScrollView } from 'react-native';

import { HeaderBar } from '@/components/HeaderBar';
import { ReorderableHabits } from '@/components/ReorderableHabits';
import { Empty, IconBtn, Screen, ScreenTitle, Section, TAB_BAR_SPACE } from '@/components/ui';
import { addDays, startOfWeek } from '@/lib/date';
import { useToday } from '@/lib/useToday';
import { useData } from '@/store/data';
import { useDrag } from '@/store/drag';
import { habitDay, habitsInOrder, isOnList, isOptional, isPaused } from '@/store/habits';
import { habitRate, sumRates } from '@/store/habitStats';

/**
 * Your habits: the ones on today first, then the "not important" ones, the ones with a day off and the paused ones.
 * One tap to check today, this week (Mon → Sun) at a glance. Press and hold a card for its menu, or
 * keep holding and drag to reorder.
 */
export default function HabitsScreen() {
  const habits = useData((s) => s.habits);
  const dragging = useDrag((s) => s.dragging);
  const today = useToday();
  const { groups, total, day, week } = useMemo(() => {
    const list = habitsInOrder(habits);
    const monday = startOfWeek(today);
    return {
      groups: [
        { label: 'TODAY', habits: list.filter((h) => !isOptional(h) && isOnList(h, today)) },
        { label: 'NOT IMPORTANT', habits: list.filter((h) => isOptional(h) && isOnList(h, today)) },
        { label: 'DAY OFF', habits: list.filter((h) => !isOnList(h, today) && !isPaused(h, today)) },
        { label: 'PAUSED', habits: list.filter((h) => isPaused(h, today)) },
      ].filter((g) => g.habits.length),
      total: list.length,
      day: habitDay(list, today),
      // "Not important" habits are left out of the numbers: doing one is a bonus, skipping one is fine.
      week: sumRates(list.filter((h) => !isOptional(h)).map((h) => habitRate(h, monday, addDays(monday, 6), today))),
    };
  }, [habits, today]);
  const kicker = [day.due ? `${day.done}/${day.due} DONE TODAY` : '', day.bonus ? `+${day.bonus} BONUS` : ''].filter(Boolean).join(' · ');
  const add = () => router.push({ pathname: '/habit/[id]', params: { id: 'new' } });

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: TAB_BAR_SPACE }}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}
      >
        <ScreenTitle
          kicker={kicker || undefined}
          title="HABITS"
          right={
            <>
              <IconBtn icon="stats-chart-outline" onPress={() => router.push('/habits-stats')} label="Habit analytics" />
              <IconBtn icon="add" accentFill onPress={add} label="New habit" />
            </>
          }
        />
        {total ? (
          <HeaderBar
            label="THIS WEEK"
            value={week.rate}
            detail={week.possible ? `${week.done} of ${week.possible} habit-days` : day.due ? 'Check off a habit to start' : 'Nothing to count yet'}
          />
        ) : (
          <Empty
            icon="repeat"
            title="NO HABITS YET"
            text="Pick a few things you want to do every day — train, read, no sugar. Then check them off."
            action="ADD A HABIT"
            onAction={add}
          />
        )}
        {groups.map((g, i) => (
          <Fragment key={g.label}>
            {/* Everything is on today: no need to say so */}
            {groups.length > 1 || g.label !== 'TODAY' ? (
              <Section label={g.label} count={g.habits.length} style={{ marginTop: i ? 24 : 0, marginBottom: 12 }} />
            ) : null}
            <ReorderableHabits habits={g.habits} today={today} />
          </Fragment>
        ))}
      </ScrollView>
    </Screen>
  );
}
