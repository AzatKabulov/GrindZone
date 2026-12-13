/* eslint-disable react-hooks/immutability --
   Shared values are written to from gesture and animation callbacks on purpose (that is how Reanimated
   moves things on the UI thread), but the rule treats anything captured by `useAnimatedStyle` as read-only. */

import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { runOnUI, scheduleOnRN } from 'react-native-worklets';

import { haptic } from '@/lib/haptics';
import { closeSwipes, markHeld, setDragging } from '@/store/drag';

/*
 * The engine behind every list you can rearrange (tasks, habits).
 *
 *   press and hold   → the row lifts
 *     · drag         → move it; the others slide out of the way
 *     · let go       → `onHold` (tasks open a quick preview; habits just settle back)
 *
 * Rows are absolutely positioned from a shared `order` (ids) and their measured heights, so a
 * drop never makes rows jump: the order shown while dragging is the order that gets saved.
 * The first frame renders in normal flow to measure the rows, then switches to absolute positions.
 *
 * <ReorderList> holds the shared state and calls `renderItem` for every item; the row it renders
 * wraps its content in <ReorderItem>.
 */

const HOLD_MS = 300;

type Positions = { pos: Record<string, number>; total: number };

function positionsFor(order: string[], heights: Record<string, number>, gap: number, estimate: number): Positions {
  'worklet';
  const pos: Record<string, number> = {};
  let y = 0;
  for (let i = 0; i < order.length; i++) {
    pos[order[i]] = y;
    y += (heights[order[i]] ?? estimate) + gap;
  }
  return { pos, total: Math.max(0, y - gap) };
}

interface Shared {
  /** Space between rows. */
  gap: number;
  /** Height assumed for a row that isn't measured yet. */
  estimate: number;
  /** Saved order (ids), mirrors the `items` prop. */
  order: SharedValue<string[]>;
  /** Order while a drag is in progress (empty when not dragging). */
  dragOrder: SharedValue<string[]>;
  heights: SharedValue<Record<string, number>>;
  layout: SharedValue<Positions>;
  activeId: SharedValue<string>;
  /** Rows are measured and absolutely positioned. */
  abs: SharedValue<boolean>;
  /** A moment after `abs`: position changes animate and rows can be dragged. */
  live: SharedValue<boolean>;
}

/** What a list hands to every row; pass it on to <ReorderItem row={…}>. */
export interface ReorderRow {
  shared: Shared;
  groups: Record<string, string>;
  onHeight: (id: string, h: number) => void;
}

export function ReorderList<T extends { id: string }>({
  items,
  groupOf,
  gap = 8,
  estimate = 56,
  renderItem,
}: {
  items: T[];
  /** Rows can only move among rows with the same group (e.g. the same due date). */
  groupOf?: (item: T) => string;
  gap?: number;
  /** Height assumed for a row until it is measured (only matters for the very first frame). */
  estimate?: number;
  renderItem: (item: T, index: number, row: ReorderRow) => ReactNode;
}) {
  const ids = useMemo(() => items.map((t) => t.id), [items]);
  const idsKey = ids.join(',');
  const groups = useMemo(() => {
    const g: Record<string, string> = {};
    for (const t of items) g[t.id] = groupOf ? groupOf(t) : '';
    return g;
  }, [items, groupOf]);

  const order = useSharedValue<string[]>(ids);
  const dragOrder = useSharedValue<string[]>([]);
  const heights = useSharedValue<Record<string, number>>({});
  const activeId = useSharedValue('');
  const abs = useSharedValue(false);
  const live = useSharedValue(false);
  const layout = useDerivedValue(() => positionsFor(dragOrder.value.length ? dragOrder.value : order.value, heights.value, gap, estimate));
  const shared = useMemo<Shared>(
    () => ({ gap, estimate, order, dragOrder, heights, layout, activeId, abs, live }),
    [gap, estimate, order, dragOrder, heights, layout, activeId, abs, live],
  );

  // Keep the shared order in step with the list we were given.
  useEffect(() => {
    runOnUI((next: string[]) => {
      'worklet';
      order.value = next;
    })(idsKey ? idsKey.split(',') : []);
  }, [idsKey, order]);

  // Rows report their heights. Once every row is measured we switch to absolute positions (on the UI
  // thread, so the switch is seamless); a moment later position changes start animating.
  const measured = useRef<Record<string, number>>({});
  const onHeight = (id: string, h: number) => {
    if (measured.current[id] === h) return;
    measured.current = { ...measured.current, [id]: h };
    heights.set(measured.current);
  };
  const goLive = () => setTimeout(() => live.set(true), 120);
  useAnimatedReaction(
    () => order.value.every((id) => heights.value[id] !== undefined),
    (all) => {
      if (all && !abs.value) {
        abs.value = true;
        scheduleOnRN(goLive);
      }
    },
  );

  const total = useSharedValue(0);
  useAnimatedReaction(
    () => layout.value.total,
    (t, prev) => {
      total.value = prev === null || !live.value ? t : withTiming(t, { duration: 220 });
    },
  );
  const box = useAnimatedStyle(() => (abs.value ? { height: live.value ? total.value : layout.value.total } : {}));

  const row: ReorderRow = { shared, groups, onHeight };

  return (
    <Animated.View style={[{ gap }, box]}>
      {items.map((t, i) => (
        <Slot key={t.id} item={t} index={i} row={row} renderItem={renderItem} />
      ))}
    </Animated.View>
  );
}

/** One item of the list. (A component, so `row` reaches `renderItem` as a prop and not as an argument of a call made while rendering.) */
function Slot<T>({
  item,
  index,
  row,
  renderItem,
}: {
  item: T;
  index: number;
  row: ReorderRow;
  renderItem: (item: T, index: number, row: ReorderRow) => ReactNode;
}) {
  return renderItem(item, index, row);
}

const LIFT_SHADOW = { shadowColor: '#000', shadowRadius: 18, shadowOffset: { width: 0, height: 10 } } as const;

/**
 * One row of a <ReorderList>: positions it, lifts it under your finger, fades it in and out.
 * `children` gets a ref to put on the view that should be measured for `onHold`.
 */
export function ReorderItem({
  id,
  row,
  onMove,
  onHold,
  alongside,
  delay = 0,
  children,
}: {
  id: string;
  row: ReorderRow;
  /** Dropped on a new slot (indexes in the list as given). */
  onMove: (from: number, to: number) => void;
  /** Held and let go without moving. Gets the node to measure (the one you attached `ref` to). */
  onHold?: (node: ViewInstance | null) => void;
  /** Another gesture on the same row (e.g. swipe to delete): whichever starts first wins. */
  alongside?: PanGesture;
  /** Wait this long before fading in (to stagger a list that has just appeared). */
  delay?: number;
  children: (ref: RefObject<ViewInstance | null>) => ReactNode;
}) {
  const { shared, groups, onHeight } = row;
  const { gap, estimate, order, dragOrder, heights, layout, activeId, abs, live } = shared;
  const ref = useRef<ViewInstance>(null);
  const top = useSharedValue(0);
  /** Finger offset while dragging (a transform, so following the finger needs no re-layout). */
  const dy = useSharedValue(0);
  const lift = useSharedValue(0);
  const moved = useSharedValue(false);
  const slot = useSharedValue(-1);

  // Follow our slot; slide when it changes (unless we're the row under the finger).
  useAnimatedReaction(
    () => layout.value.pos[id],
    (y, prev) => {
      if (y === undefined || activeId.value === id) return;
      top.value = prev === null || prev === undefined || !live.value ? y : withTiming(y, { duration: 220 });
    },
  );

  const style = useAnimatedStyle(() => {
    const on = activeId.value === id;
    // Until animations are on, sit exactly on the computed slot (no lag behind the reaction above).
    const y = live.value ? top.value : (layout.value.pos[id] ?? 0);
    return {
      position: abs.value ? 'absolute' : 'relative',
      left: 0,
      right: 0,
      top: abs.value ? y : 0,
      zIndex: on ? 20 : 0,
      transform: [{ translateY: dy.value }, { scale: 1 + lift.value * 0.03 }],
      shadowOpacity: lift.value * 0.35,
    };
  });

  const lifted = () => {
    closeSwipes();
    setDragging(true);
    haptic.medium();
  };
  const crossed = () => haptic.tap();
  const released = () => {
    setDragging(false);
    onHold?.(ref.current);
  };
  const dropped = (from: number, to: number) => {
    setDragging(false);
    if (from !== to) {
      haptic.light();
      onMove(from, to);
    }
  };

  const pan = usePanGesture({
    enabled: live,
    activateAfterLongPress: HOLD_MS,
    onActivate: () => {
      'worklet';
      activeId.value = id;
      dy.value = 0;
      moved.value = false;
      slot.value = order.value.indexOf(id);
      lift.value = withSpring(1, { damping: 16, stiffness: 260 });
      scheduleOnRN(lifted);
    },
    onUpdate: (e) => {
      'worklet';
      if (activeId.value !== id) return;
      if (!moved.value && Math.abs(e.translationY) > 8) moved.value = true;
      dy.value = e.translationY;
      if (!moved.value) return;

      // Where would we land? Count the rows whose middle is above ours, among rows of our group.
      const saved = order.value;
      const base = positionsFor(saved, heights.value, gap, estimate).pos;
      const mid = top.value + dy.value + (heights.value[id] ?? estimate) / 2;
      const others = saved.filter((x) => x !== id);
      let t = 0;
      for (let i = 0; i < others.length; i++) {
        const o = others[i];
        if (base[o] + (heights.value[o] ?? estimate) / 2 < mid) t = i + 1;
      }
      const g = groups[id];
      let lo = -1;
      let hi = -1;
      for (let i = 0; i < others.length; i++) {
        if (groups[others[i]] === g) {
          if (lo < 0) lo = i;
          hi = i + 1;
        }
      }
      if (lo < 0) t = saved.indexOf(id);
      else t = Math.max(lo, Math.min(hi, t));

      if (t !== slot.value) {
        slot.value = t;
        const next = others.slice();
        next.splice(t, 0, id);
        dragOrder.value = next;
        scheduleOnRN(crossed);
      }
    },
    onDeactivate: () => {
      'worklet';
      if (activeId.value !== id) return;
      scheduleOnRN(markHeld);
      lift.value = withTiming(0, { duration: 180 });

      // Held and let go without moving: hand over to `onHold`.
      if (!moved.value) {
        dy.value = withTiming(0, { duration: 120 });
        activeId.value = '';
        dragOrder.value = [];
        scheduleOnRN(released);
        return;
      }

      const final = dragOrder.value.length ? dragOrder.value : order.value;
      const from = order.value.indexOf(id);
      const to = final.indexOf(id);
      // Jump `top` to the new slot and glide the transform from where the finger left the row.
      const slotY = layout.value.pos[id] ?? top.value;
      dy.value = top.value + dy.value - slotY;
      top.value = slotY;
      dy.value = withTiming(0, { duration: 170 }, () => {
        // The order on screen becomes the saved order right away, so nothing moves when the store catches up.
        order.value = final;
        dragOrder.value = [];
        activeId.value = '';
        scheduleOnRN(dropped, from, to);
      });
    },
    onFinalize: (e) => {
      'worklet';
      // Interrupted (e.g. a system gesture): put everything back.
      if (e.canceled && activeId.value === id) {
        lift.value = withTiming(0, { duration: 150 });
        dragOrder.value = [];
        activeId.value = '';
        dy.value = withTiming(0, { duration: 180 });
        scheduleOnRN(setDragging, false);
      }
    },
  });

  // Hold (to drag or preview) and the other gesture (e.g. swipe to delete) compete: whichever starts first wins.
  const gesture = useCompetingGestures(...(alongside ? [pan, alongside] : [pan]));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        entering={FadeIn.delay(delay).duration(220)}
        exiting={FadeOut.duration(160)}
        onLayout={(e) => onHeight(id, e.nativeEvent.layout.height)}
        style={[LIFT_SHADOW, style]}
      >
        {children(ref)}
      </Animated.View>
    </GestureDetector>
  );
}
