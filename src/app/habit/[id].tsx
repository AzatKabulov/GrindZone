import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DaysPicker } from '@/components/DaysPicker';
import { EmojiButton } from '@/components/EmojiPicker';
import { FxHost } from '@/components/FxHost';
import { MonthGrid, MonthHeader, shiftMonth, useCellSize } from '@/components/MonthCalendar';
import { FieldLabel, SheetHeader } from '@/components/pickers';
import { Button, Card, Txt } from '@/components/ui';
import { addDays, niceLabel, parseKey, startOfWeek } from '@/lib/date';
import { haptic } from '@/lib/haptics';
import { useDiscardGuard } from '@/lib/useDiscardGuard';
import { useToday } from '@/lib/useToday';
import { deleteHabit, pauseHabit, resumeHabit, setHabitDays, toggleHabit } from '@/store/actions';
import { useData, type Habit } from '@/store/data';
import { daysBeforePause, daysLabel, EVERY_DAY, habitBest, habitStart, habitStreak, isOptional, isPaused, isScheduled, planOn } from '@/store/habits';
import { habitRate } from '@/store/habitStats';
import { alpha, fonts, useTheme } from '@/theme';

/**
 * Create a habit, or see its history (tap any past day to fix it) and edit it. Changes to an existing
 * habit save as you make them.
 */
export default function HabitScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const isNew = params.id === 'new';
  const habit = useData((s) => (isNew ? undefined : s.habits[params.id]));
  const { create, patch } = useData.getState();
  const { c, accent, onAccent } = useTheme();
  const insets = useSafeAreaInsets();

  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const size = useCellSize(76);
  const [title, setTitle] = useState(habit?.title ?? '');
  const [emoji, setEmoji] = useState(habit?.emoji ?? '');
  // The name of an existing habit saves when you finish typing, and on leaving however the sheet is
  // closed. (An empty name is ignored: the habit keeps the one it had.)
  const typed = useRef<string | null>(null);
  const onTitle = (v: string) => {
    typed.current = v;
    setTitle(v);
  };
  const saveTitle = () => {
    if (!isNew && typed.current !== null) rename(params.id, typed.current);
  };
  useEffect(
    () => () => {
      if (!isNew && typed.current !== null) rename(params.id, typed.current);
    },
    [isNew, params.id],
  );
  const onEmoji = (v: string) => {
    setEmoji(v);
    if (habit) patch('habits', habit.id, { emoji: v });
  };
  // Optional: left out of every percentage. A new habit saves the switch and the days with the habit.
  const [newDays, setNewDays] = useState(EVERY_DAY);
  const [newOptional, setNewOptional] = useState(false);
  const optional = habit ? isOptional(habit) : newOptional;
  const setOptional = (v: boolean) => {
    haptic.light();
    if (habit) patch('habits', habit.id, { optional: v });
    else setNewOptional(v);
  };
  // An existing habit saves as you go; only a new one can be lost.
  const leave = useDiscardGuard(isNew && !!(title.trim() || emoji));
  const close = () => (router.canGoBack() ? router.back() : router.replace('/habits'));

  const add = () => {
    if (!title.trim()) return haptic.warning();
    const everyDay = newDays.length === EVERY_DAY.length;
    create('habits', {
      title: title.trim(),
      emoji,
      optional: newOptional,
      schedule: everyDay ? [] : [{ from: '', days: newDays }],
      sort_order: Date.now(),
    });
    haptic.medium();
    leave();
    close();
  };

  if (!isNew && !habit) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bgElevated }}>
        <SheetHeader kicker="HABIT" title="NOT FOUND" onClose={close} />
      </View>
    );
  }

  const paused = !!habit && isPaused(habit, today);
  const days = habit ? planOn(habit, today) : newDays;
  const checks = new Set(habit?.checks ?? []);
  const start = habit ? habitStart(habit) : today;
  const monthEnd = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const monthRate = habit ? habitRate(habit, `${month}-01`, monthEnd, today) : null;
  const monday = startOfWeek(today);
  const weekDone = habit ? habitRate(habit, monday, addDays(monday, 6), today).done : 0;
  // Only worth a legend when the month on screen has one.
  const daysOff = !!habit && !optional && Array.from({ length: 31 }, (_, i) => addDays(`${month}-01`, i)).some((d) => d <= monthEnd && d >= start && d <= today && !checks.has(d) && !isScheduled(habit, d));
  const last30 = habit ? [...checks].filter((d) => d > addDays(today, -30) && d <= today).length : 0;

  return (
    <View style={{ flex: 1, backgroundColor: c.bgElevated }}>
      <View style={{ flex: 1 }}>
        <SheetHeader kicker={isNew ? 'NEW' : 'HABIT'} title={isNew ? 'NEW HABIT' : 'HABIT'} onClose={close} />
        <ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive" contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: insets.bottom + 40, gap: 24 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <EmojiButton value={emoji} onChange={onEmoji} />
            <TextInput
              value={title}
              onChangeText={onTitle}
              onEndEditing={saveTitle}
              returnKeyType="done"
              placeholder="e.g. Train, Read 20 pages, No sugar"
              placeholderTextColor={c.textFaint}
              selectionColor={accent}
              autoFocus={isNew}
              style={{ flex: 1, minWidth: 0, fontFamily: fonts.semibold, fontSize: 24, color: c.text, paddingVertical: 6 }}
            />
          </View>

          {habit && paused ? (
            <Card style={{ gap: 14 }}>
              <View style={{ gap: 3 }}>
                <Txt variant="title">Paused{pausedSince(habit) ? ` since ${niceLabel(pausedSince(habit), today)}` : ''}</Txt>
                <Txt variant="small" color={c.textDim}>
                  Nothing counts as a miss{optional ? '' : ` and your streak waits. When you resume: ${daysLabel(daysBeforePause(habit))}`}.
                </Txt>
              </View>
              <Button label="RESUME HABIT" icon="play" onPress={() => resumeHabit(habit.id)} />
            </Card>
          ) : optional ? null : (
            <View>
              <FieldLabel>WHICH DAYS</FieldLabel>
              <DaysPicker value={days} onChange={(d) => (habit ? setHabitDays(habit.id, d) : setNewDays(d))} />
              <Txt variant="small" color={c.textFaint} style={{ marginTop: 10 }}>
                {habit
                  ? 'Days off never break your streak. A change counts from today; past days stay as they were.'
                  : 'Days off never count as a miss or break your streak.'}
              </Txt>
            </View>
          )}

          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 3 }}>
              <Txt variant="title">Optional</Txt>
              <Txt variant="small" color={c.textDim}>
                Skipping days is fine (gym, say). It stays out of your percentages and has no streak to lose; doing it is a bonus.
              </Txt>
            </View>
            <Switch value={optional} onValueChange={setOptional} trackColor={{ true: accent, false: c.surface3 }} thumbColor="#FFFFFF" accessibilityLabel="Optional habit" />
          </Card>

          {habit ? (
            <Card style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row' }}>
                {optional ? (
                  <>
                    <Stat label="THIS WEEK" value={String(weekDone)} />
                    <Stat label="LAST 30 DAYS" value={String(last30)} />
                  </>
                ) : (
                  <>
                    <Stat label="STREAK" value={`${habitStreak(habit, today)}D`} />
                    <Stat label="BEST" value={`${habitBest(habit)}D`} />
                  </>
                )}
                <Stat label="TOTAL" value={String(habit.checks?.length ?? 0)} />
              </View>
              <MonthHeader month={month} onShift={(n) => setMonth(shiftMonth(month, n))} canNext={month < today.slice(0, 7)} />
              <MonthGrid
                month={month}
                size={size}
                renderDay={(d) => {
                  const done = checks.has(d);
                  const future = d > today;
                  const counted = d >= start && !future && (optional || isScheduled(habit, d));
                  return (
                    <Pressable
                      disabled={future}
                      onPress={() => toggleHabit(habit.id, d)}
                      accessibilityLabel={`${d}: ${done ? 'done' : 'not done'}`}
                      style={{
                        width: size,
                        height: size,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: done ? accent : counted ? c.surface2 : 'transparent',
                        borderWidth: d === today ? 1.5 : counted || done ? 0 : 1,
                        borderColor: d === today ? c.text : alpha(c.border, 0.8),
                        opacity: future ? 0.35 : 1,
                      }}
                    >
                      <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: done ? onAccent : counted ? c.text : c.textFaint }}>
                        {parseKey(d).getDate()}
                      </Text>
                      {done ? <Ionicons name="checkmark-sharp" size={11} color={onAccent} style={{ marginTop: -1 }} /> : null}
                    </Pressable>
                  );
                }}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: accent }} />
                  <Txt variant="small" color={c.textDim}>Done</Txt>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c.surface2 }} />
                  <Txt variant="small" color={c.textDim}>{optional ? 'Skipped' : 'Missed'}</Txt>
                </View>
                {daysOff ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 12, height: 12, borderRadius: 3, borderWidth: 1, borderColor: c.borderStrong }} />
                    <Txt variant="small" color={c.textDim}>Day off</Txt>
                  </View>
                ) : null}
                <Txt variant="small" color={c.textFaint} style={{ flex: 1, textAlign: 'right' }}>
                  {optional
                    ? monthRate && monthRate.done
                      ? `${monthRate.done} ${monthRate.done === 1 ? 'day' : 'days'}`
                      : ''
                    : monthRate && monthRate.possible
                      ? `${monthRate.done}/${monthRate.possible} days · ${Math.round((monthRate.rate ?? 0) * 100)}%`
                      : ''}
                </Txt>
              </View>
              <Txt variant="small" color={c.textFaint}>
                Tap a day to mark it done or not done.
              </Txt>
            </Card>
          ) : null}

          {habit ? (
            <View style={{ gap: 10 }}>
              {paused ? null : <Button label="PAUSE HABIT" icon="pause" variant="outline" onPress={() => pauseHabit(habit.id)} />}
              <Button label="DELETE HABIT" icon="trash-outline" variant="danger" onPress={() => deleteHabit(habit.id, close)} />
              <Txt variant="small" color={c.textFaint} style={{ textAlign: 'center', marginTop: 4 }}>
                Changes save as you make them.
              </Txt>
            </View>
          ) : (
            <Button label="ADD HABIT" icon="add" onPress={add} disabled={!title.trim()} />
          )}
        </ScrollView>
      </View>
      <FxHost inSheet />
    </View>
  );
}

/** Save a new name for a habit, unless it's empty or the same. */
function rename(id: string, name: string) {
  const { habits, patch } = useData.getState();
  const cur = habits[id];
  const title = name.trim();
  if (cur && !cur.deleted && title && title !== cur.title) patch('habits', id, { title });
}

/** The day a paused habit was paused ('' if it never ran). */
const pausedSince = (h: Habit) => h.schedule?.[h.schedule.length - 1]?.from ?? '';

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Txt variant="h2">{value}</Txt>
      <Txt variant="label" style={{ fontSize: 9 }}>
        {label}
      </Txt>
    </View>
  );
}
