import { memo } from 'react';
import { View } from 'react-native';
import { GestureDetector, useCompetingGestures } from 'react-native-gesture-handler';

import { moveTask } from '@/store/actions';
import type { Task } from '@/store/data';
import { usePeek, type Rect } from '@/store/peek';
import { ReorderableList, type HoldGesture } from './ReorderableList';
import { SwipeFrame, useSwipeToDelete } from './SwipeToDelete';
import { TaskRow } from './TaskRow';

/*
 * A task list you can rearrange (the hold-and-drag itself lives in ReorderableList).
 *
 *   tap              → open the task
 *   swipe left       → Delete (see SwipeToDelete)
 *   press and hold   → the row lifts
 *     · let go       → quick preview (blurred background, steps, actions)
 *     · drag         → move it; the others slide out of the way
 */

const peek = (id: string, rect: Rect | null) => usePeek.getState().open(id, rect);

export const ReorderableTasks = memo(function ReorderableTasks({
  tasks,
  groupOf,
  showDue = true,
}: {
  tasks: Task[];
  /** Rows can only move among rows with the same group (e.g. the same due date). */
  groupOf?: (t: Task) => string;
  showDue?: boolean;
}) {
  return (
    <ReorderableList
      items={tasks}
      groupOf={groupOf}
      onMove={(from, to) => moveTask(tasks, from, to)}
      onHoldRelease={peek}
      renderRow={(t, hold) => <Row task={t} hold={hold} showDue={showDue} />}
    />
  );
});

function Row({ task, hold, showDue }: { task: Task; hold: HoldGesture; showDue: boolean }) {
  // Hold (to drag or preview) and swipe (to delete) compete: whichever starts first wins.
  const swipe = useSwipeToDelete(task.id);
  const gesture = useCompetingGestures(hold, swipe.gesture);
  return (
    <GestureDetector gesture={gesture}>
      <View>
        <SwipeFrame swipe={swipe}>
          <TaskRow task={task} showDue={showDue} managed />
        </SwipeFrame>
      </View>
    </GestureDetector>
  );
}
