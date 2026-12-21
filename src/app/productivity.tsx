import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dial } from '@/components/productivity/Dial';
import { DayStrip } from '@/components/productivity/DayStrip';
import { SheetHeader } from '@/components/pickers';
import { Button, Card, IconBtn, Press, Txt } from '@/components/ui';
import { addDays, dayNum, diffDays, monthShort, weekday } from '@/lib/date';
import { haptic } from '@/lib/haptics';
import { useToday } from '@/lib/useToday';
import { clearProductivity, setProductivity } from '@/store/actions';
import { useData } from '@/store/data';
import { useFocus } from '@/store/focus';
import { alive, isOptional, productivityByDay, taskDays } from '@/store/selectors';
import { fonts, useTheme } from '@/theme';

/**
 * Rate how productive a day was, 0–100, by turning a ring. Pick any day up to today: arrows step
 * one day, the strip jumps through the last weeks. The rating is saved the moment you let go.
 */
export default function ProductivityScreen() {
  const { c, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const params = useLocalSearchParams<{ date?: string }>();
  const today = useToday();
  const [day, setDay] = useState(() => (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.date <= today ? params.date : today));

  const days = useData((s) => s.days);
  const tasks = useData((s) => s.tasks);
  const habits = useData((s) => s.habits);
  const focusHistory = useFocus((s) => s.history);
  const ratings = useMemo(() => productivityByDay(days), [days]);
  const value = ratings[day] ?? null;

  // "✓ SAVED" for a moment after every change.
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  const flashSaved = () => {
    setSaved(true);
    clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 1500);
  };

  const rate = (v: number) => {
    setProductivity(day, v);
    flashSaved();
  };
  const nudge = (n: number) => {
    haptic.tap();
    rate(Math.max(0, Math.min(100, (value ?? (n > 0 ? 0 : 1)) + n)));
  };
  const select = (k: string) => {
    if (k > today) return;
    setDay(k);
    setSaved(false);
  };
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // What happened that day, to help you judge it.
  const facts = useMemo(() => {
    const t = taskDays(tasks, today)[day];
    const tTotal = t ? t.done.length + t.missed.length : 0;
    // Optional habits aren't counted.
    const live = alive(habits).filter((h) => !isOptional(h));
    const hDone = live.filter((h) => (h.checks ?? []).includes(day)).length;
    return {
      tasks: tTotal ? `${t!.done.length}/${tTotal}` : '—',
      habits: live.length ? `${hDone}/${live.length}` : '—',
      focus: focusHistory[day] ? `${focusHistory[day]}×` : '—',
    };
  }, [tasks, habits, focusHistory, day, today]);

  const ago = diffDays(day, today);
  const sub = ago === 0 ? 'TODAY' : ago === 1 ? 'YESTERDAY' : `${ago} DAYS AGO`;
  const compact = height < 720;
  // The dial takes whatever room is left between the strip and the buttons.
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const dial = room ? Math.max(200, Math.min(room.w - 40, room.h - 24, 340)) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: c.bgElevated }}>
      <SheetHeader kicker="DAILY CHECK-IN" title="PRODUCTIVITY" onClose={close} />

      {/* which day */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginTop: 2 }}>
        <IconBtn icon="chevron-back" size={36} onPress={() => select(addDays(day, -1))} />
        <Press scaleTo={0.97} onPress={() => select(today)} disabled={day === today} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
          <Txt variant="h2">
            {weekday(day)} · {dayNum(day)} {monthShort(day)}
          </Txt>
          {saved ? (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(200)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="checkmark" size={12} color={accent} />
              <Text style={{ fontFamily: fonts.mono, fontSize: 10.5, lineHeight: 14, letterSpacing: 1.6, color: accent }}>SAVED</Text>
            </Animated.View>
          ) : (
            <Txt variant="label">{sub}</Txt>
          )}
        </Press>
        <IconBtn icon="chevron-forward" size={36} onPress={() => select(addDays(day, 1))} disabled={day >= today} />
      </View>

      <View style={{ marginTop: 14 }}>
        <DayStrip selected={day} today={today} ratings={ratings} onSelect={select} />
      </View>

      {/* the dial */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setRoom({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {dial ? <Dial size={dial} value={value} dayKey={day} onCommit={rate} /> : null}
      </View>

      {/* fine tuning */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 }}>
        <IconBtn icon="remove" size={46} onPress={() => nudge(-1)} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          {value !== null ? (
            <Button
              label="CLEAR"
              variant="ghost"
              small
              icon="close"
              onPress={() => {
                clearProductivity(day);
                haptic.warning();
              }}
            />
          ) : (
            <Txt variant="small" color={c.textDim} style={{ textAlign: 'center' }}>
              Turn the ring to rate this day
            </Txt>
          )}
        </View>
        <IconBtn icon="add" size={46} onPress={() => nudge(1)} />
      </View>

      {!compact ? (
        <Card style={{ flexDirection: 'row', marginHorizontal: 20, marginTop: 18 }}>
          <Fact icon="checkmark-circle-outline" label="TASKS" value={facts.tasks} />
          <Fact icon="repeat" label="HABITS" value={facts.habits} />
          <Fact icon="timer-outline" label="FOCUS" value={facts.focus} />
        </Card>
      ) : null}
      <View style={{ height: insets.bottom + 16 }} />
    </View>
  );
}

function Fact({ icon, label, value }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Ionicons name={icon} size={13} color={c.textDim} />
        <Txt variant="label" style={{ fontSize: 9 }}>
          {label}
        </Txt>
      </View>
      <Txt variant="h2" style={{ fontSize: 22 }}>
        {value}
      </Txt>
    </View>
  );
}
