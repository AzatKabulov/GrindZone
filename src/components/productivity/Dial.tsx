import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedProps, useAnimatedReaction, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G, Line } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Display, displayWidth } from '@/components/Display';
import { alpha as withAlpha, fonts, useTheme } from '@/theme';
import { followDial, pointAt, TAU, valueAtPoint, verdict } from '@/lib/dial';
import { haptic } from '@/lib/haptics';

const ACircle = Animated.createAnimatedComponent(Circle);

/**
 * A round slider for "how productive was this day": grab the ring anywhere and turn it.
 *   - starts at 12 o'clock and fills clockwise, 0 → 100, with the number in the middle
 *   - the arc and the knob follow the finger on the UI thread; the number and the haptic ticks
 *     only update when the whole percent changes
 *   - every percent is a light tick, every 10 a firmer notch, the ends a heavy bump
 *   - nothing is saved while turning; `onCommit` gets the final value when the finger lifts
 *
 * `value` is the saved rating (null = not rated). `dayKey` changes with the day being rated, so
 * switching days animates the ring to that day's rating.
 */
export function Dial({
  size,
  value,
  dayKey,
  onCommit,
}: {
  size: number;
  value: number | null;
  dayKey: string;
  onCommit: (v: number) => void;
}) {
  const { c, accent } = useTheme();

  const STROKE = Math.round(size * 0.095);
  const BAND = 12; // tick marks around the outside
  const cx = size / 2;
  const R = size / 2 - BAND - 12 - STROKE / 2;
  const circ = 2 * Math.PI * R;
  const KNOB = STROKE * 0.66;

  const p = useSharedValue(value ?? 0);
  const last = useSharedValue(Math.round(value ?? 0));
  const armed = useSharedValue(false);
  const grab = useSharedValue(0);
  const [shown, setShown] = useState(Math.round(value ?? 0));
  const [touchedFor, setTouchedFor] = useState<string | null>(null);
  const rated = value !== null || touchedFor === dayKey;
  const lastHaptic = useRef(0);

  // Saved rating changed (another day picked, ± buttons, sync): glide there.
  useEffect(() => {
    p.set(withTiming(value ?? 0, { duration: 480, easing: Easing.out(Easing.cubic) }));
  }, [value, dayKey, p]);

  // Keep the number in the middle in step with the ring, whatever moved it.
  useAnimatedReaction(
    () => Math.round(p.get()),
    (v, prev) => {
      if (v !== prev) scheduleOnRN(setShown, v);
    },
  );

  const step = (v: number) => {
    const now = Date.now();
    if (v === 0 || v === 100) haptic.heavy();
    else if (v % 10 === 0) haptic.medium();
    else if (now - lastHaptic.current >= 28) haptic.tap();
    else return;
    lastHaptic.current = now;
  };
  const commit = (v: number) => {
    haptic.light();
    onCommit(v);
    // From here on the saved rating (`value`) says whether the day is rated, so "Clear" really clears.
    setTouchedFor(null);
  };

  const gesture = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      'worklet';
      const dx = e.x - cx;
      const dy = e.y - cx;
      const dist = Math.sqrt(dx * dx + dy * dy);
      // The ring and a generous margin around it; the middle belongs to the number.
      armed.set(dist > R * 0.45 && dist < size / 2 + 24);
      if (!armed.get()) return;
      grab.set(withSpring(1, { damping: 14, stiffness: 320 }));
      const v = valueAtPoint(cx, cx, e.x, e.y);
      p.set(v);
      scheduleOnRN(setTouchedFor, dayKey);
      const iv = Math.round(v);
      last.set(iv);
      scheduleOnRN(step, iv);
    },
    onUpdate: (e) => {
      'worklet';
      if (!armed.get()) return;
      const next = followDial(p.get(), valueAtPoint(cx, cx, e.x, e.y));
      p.set(next);
      const iv = Math.round(next);
      if (iv !== last.get()) {
        last.set(iv);
        scheduleOnRN(step, iv);
      }
    },
    onFinalize: () => {
      'worklet';
      if (!armed.get()) return;
      armed.set(false);
      grab.set(withSpring(0, { damping: 16, stiffness: 260 }));
      const v = Math.round(p.get());
      p.set(withTiming(v, { duration: 140 }));
      scheduleOnRN(commit, v);
    },
  });

  const arc = useAnimatedProps(() => ({ strokeDashoffset: circ * (1 - p.get() / 100) }));
  const knob = useAnimatedProps(() => {
    const pt = pointAt(cx, cx, R, p.get());
    return { cx: pt.x, cy: pt.y, r: KNOB * (1 + 0.2 * grab.get()) };
  });

  const ticks = useMemo(
    () =>
      Array.from({ length: 50 }, (_, i) => {
        const v = i * 2;
        const a = (v / 100) * TAU - Math.PI / 2;
        const outer = size / 2 - 1.5;
        const inner = outer - (v === 0 ? 12 : i % 5 === 0 ? 9 : 5);
        return { v, major: i % 5 === 0, x1: cx + outer * Math.cos(a), y1: cx + outer * Math.sin(a), x2: cx + inner * Math.cos(a), y2: cx + inner * Math.sin(a) };
      }),
    [size, cx],
  );

  const BIG = Math.round(size * 0.36);
  const pctSize = Math.round(BIG * 0.38);
  const pctWidth = displayWidth('%', pctSize) + 4;

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={{ width: size, height: size }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Productivity"
        accessibilityValue={{ min: 0, max: 100, now: shown }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onCommit(Math.max(0, Math.min(100, shown + (e.nativeEvent.actionName === 'increment' ? 5 : -5))))}
      >
        <Svg width={size} height={size}>
          {ticks.map((t) => {
            const lit = rated && t.v <= shown;
            const start = t.v === 0;
            return (
              <Line
                key={t.v}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={start || lit ? accent : t.major ? c.textFaint : c.borderStrong}
                strokeWidth={start ? 2.6 : t.major ? 2 : 1.4}
                strokeLinecap="round"
              />
            );
          })}
          <Circle cx={cx} cy={cx} r={R} stroke={c.surface3} strokeWidth={STROKE} fill="none" />
          {rated ? (
            <G rotation={-90} origin={`${cx}, ${cx}`}>
              {/* soft glow: the same arc, wider and fainter, underneath */}
              <ACircle cx={cx} cy={cx} r={R} stroke={withAlpha(accent, 0.1)} strokeWidth={STROKE + 18} fill="none" strokeLinecap="round" strokeDasharray={`${circ} ${circ}`} animatedProps={arc} />
              <ACircle cx={cx} cy={cx} r={R} stroke={withAlpha(accent, 0.18)} strokeWidth={STROKE + 8} fill="none" strokeLinecap="round" strokeDasharray={`${circ} ${circ}`} animatedProps={arc} />
              <ACircle cx={cx} cy={cx} r={R} stroke={accent} strokeWidth={STROKE} fill="none" strokeLinecap="round" strokeDasharray={`${circ} ${circ}`} animatedProps={arc} />
            </G>
          ) : null}
          <ACircle
            animatedProps={knob}
            fill={rated ? c.text : c.surface2}
            stroke={rated ? accent : c.borderStrong}
            strokeWidth={rated ? 3 : 2}
          />
        </Svg>

        {/* the number in the middle; touches pass through to the ring */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 12 }]}>
          <Text style={{ fontFamily: fonts.mono, fontSize: 10.5, lineHeight: 14, letterSpacing: 1.8, color: c.textDim }}>PRODUCTIVITY</Text>
          {/* the % hangs off the top right; an equal spacer on the left keeps the number itself centred */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
            <View style={{ width: pctWidth - 4 }} />
            <Display size={BIG} color={rated ? c.text : c.textFaint} tracking={0}>
              {String(rated ? shown : 0)}
            </Display>
            <View style={{ width: pctWidth - 4, alignItems: 'flex-start', opacity: rated ? 1 : 0 }}>
              <Display size={pctSize} color={c.textDim} tracking={0}>%</Display>
            </View>
          </View>
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, lineHeight: 15, letterSpacing: 1.8, color: rated ? accent : c.textDim }}>
            {rated ? verdict(shown) : 'DRAG THE RING'}
          </Text>
        </View>
      </View>
    </GestureDetector>
  );
}
