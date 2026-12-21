import { memo } from 'react';
import { View } from 'react-native';

import { moveHabit } from '@/store/actions';
import type { Habit } from '@/store/data';
import { HabitCard } from './HabitCard';
import { openHabitMenu } from './habitMenu';
import { ReorderItem, ReorderList, type ReorderRow } from './reorder';

/*
 * The habit cards, in your own order.
 *
 *   tap              → open the habit (or tick a day)
 *   press and hold   → the card lifts
 *     · let go       → its menu (done, edit, pause, delete)
 *     · drag         → move it; the others slide out of the way
 *
 * Same engine as the task list (see reorder.tsx). The order is saved in `sort_order`, so Today and
 * the habit analytics list the habits the same way.
 */

export const ReorderableHabits = memo(function ReorderableHabits({ habits, today }: { habits: Habit[]; today: string }) {
  const onMove = (from: number, to: number) => moveHabit(habits, from, to);

  return (
    <ReorderList
      items={habits}
      gap={12}
      // A habit card is about 150 tall; it only matters for the first frame, before the cards are measured.
      estimate={150}
      renderItem={(h, i, row) => <Item habit={h} today={today} index={i} row={row} onMove={onMove} />}
    />
  );
});

const Item = memo(function Item({
  habit,
  today,
  index,
  row,
  onMove,
}: {
  habit: Habit;
  today: string;
  index: number;
  row: ReorderRow;
  onMove: (from: number, to: number) => void;
}) {
  return (
    <ReorderItem id={habit.id} row={row} onMove={onMove} onHold={() => openHabitMenu(habit)} delay={Math.min(index, 8) * 40}>
      {(ref) => (
        <View ref={ref} collapsable={false}>
          <HabitCard habit={habit} today={today} />
        </View>
      )}
    </ReorderItem>
  );
});
