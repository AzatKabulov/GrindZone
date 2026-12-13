import { memo } from 'react';
import { View, type ViewInstance } from 'react-native';

import { moveTask } from '@/store/actions';
import type { Task } from '@/store/data';
import { usePeek } from '@/store/peek';
import { ReorderItem, ReorderList, type ReorderRow } from './reorder';
import { SwipeFrame, useSwipeToDelete } from './SwipeToDelete';
import { TaskRow } from './TaskRow';

/*
 * A task list you can rearrange.
 *
 *   tap              → open the task
 *   swipe left       → Delete (see SwipeToDelete)
 *   press and hold   → the row lifts
 *     · let go       → quick preview (blurred background, steps, actions)
 *     · drag         → move it; the others slide out of the way (see reorder.tsx)
 */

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
  const onMove = (from: number, to: number) => moveTask(tasks, from, to);

  return (
    <ReorderList
      items={tasks}
      groupOf={groupOf}
      gap={8}
      estimate={56}
      renderItem={(t, _i, row) => <Item task={t} row={row} onMove={onMove} showDue={showDue} />}
    />
  );
});

const Item = memo(function Item({
  task,
  row,
  onMove,
  showDue,
}: {
  task: Task;
  row: ReorderRow;
  onMove: (from: number, to: number) => void;
  showDue: boolean;
}) {
  const id = task.id;
  const swipe = useSwipeToDelete(id);
  const peek = (node: ViewInstance | null) => {
    if (!node?.measureInWindow) return usePeek.getState().open(id, null);
    node.measureInWindow((x, y, w, h) => usePeek.getState().open(id, { x, y, w, h }));
  };

  return (
    <ReorderItem id={id} row={row} onMove={onMove} onHold={peek} alongside={swipe.gesture}>
      {(ref) => (
        <SwipeFrame swipe={swipe}>
          <View ref={ref} collapsable={false}>
            <TaskRow task={task} showDue={showDue} managed />
          </View>
        </SwipeFrame>
      )}
    </ReorderItem>
  );
});
