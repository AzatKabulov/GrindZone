import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView } from 'react-native';

import { HeaderBar } from '@/components/HeaderBar';
import { ReorderableHabits } from '@/components/ReorderableHabits';
import { Empty, IconBtn, Screen, ScreenTitle, TAB_BAR_SPACE } from '@/components/ui';
import { addDays, startOfWeek } from '@/lib/date';
import { useToday } from '@/lib/useToday';
import { useData, type Habit } from '@/store/data';
import { useDrag } from '@/store/drag';
import { habitRate } from '@/store/habitStats';
import { alive, isOptional } from '@/store/selectors';

const byOrder = (a: Habit, b: Habit) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);

/** Daily habits: one tap to check today, this week (Mon → Sun) at a glance. Press and hold a card to reorder. */
export default function HabitsScreen() {
  const habits = useData((s) => s.habits);
  const dragging = useDrag((s) => s.dragging);
  const today = useToday();
  // The habits in your own order, and how this week is going. Optional habits are left out of the
  // numbers: doing one is a bonus, skipping one is fine.
  const { list, required, doneToday, bonus, wDone, wPossible } = useMemo(() => {
    const list = alive(habits).sort(byOrder);
    const required = list.filter((h) => !isOptional(h));
    const monday = startOfWeek(today);
    let wDone = 0;
    let wPossible = 0;
    for (const h of required) {
      const r = habitRate(h, monday, addDays(monday, 6), today);
      wDone += r.done;
      wPossible += r.possible;
    }
    const done = (h: Habit) => (h.checks ?? []).includes(today);
    return { list, required: required.length, doneToday: required.filter(done).length, bonus: list.filter((h) => isOptional(h) && done(h)).length, wDone, wPossible };
  }, [habits, today]);
  const kicker = [required ? `${doneToday}/${required} DONE TODAY` : '', bonus ? `+${bonus} BONUS` : ''].filter(Boolean).join(' · ');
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
              <IconBtn icon="stats-chart-outline" onPress={() => router.push('/habits-stats')} />
              <IconBtn icon="add" accentFill onPress={add} />
            </>
          }
        />
        {list.length ? (
          <HeaderBar
            label="THIS WEEK"
            value={wPossible ? wDone / wPossible : null}
            detail={wPossible ? `${wDone} of ${wPossible} habit-days` : required ? 'Check off a habit to start' : 'Only optional habits: nothing to count'}
          />
        ) : null}
        {list.length === 0 ? (
          <Empty
            icon="repeat"
            title="NO HABITS YET"
            text="Pick a few things you want to do every day — train, read, no sugar. Then check them off."
            action="ADD A HABIT"
            onAction={add}
          />
        ) : (
          <ReorderableHabits habits={list} today={today} />
        )}
      </ScrollView>
    </Screen>
  );
}
