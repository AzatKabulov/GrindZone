import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { addDays, niceLabel, startOfWeek, weekdayShort } from '@/lib/date';
import { resumeHabit, toggleHabit } from '@/store/actions';
import type { Habit } from '@/store/data';
import { justHeld } from '@/store/drag';
import { daysLabel, EVERY_DAY, habitStreak, isOptional, isPaused, isScheduled, planOn } from '@/store/habits';
import { alpha, fonts, useTheme } from '@/theme';
import { Press, Txt } from './ui';

/**
 * One habit: emoji, title, streak and days, a big check for today and this week (Mon → Sun) underneath.
 * Days off are outlined, not filled: there's nothing to miss. A paused habit gets a Resume button instead.
 * Press and hold lifts the card (menu, or drag to reorder: see ReorderableHabits), so a tap that is
 * really the end of a hold is ignored (`justHeld`).
 */
export const HabitCard = memo(function HabitCard({ habit, today }: { habit: Habit; today: string }) {
  const { c, accent, onAccent } = useTheme();
  const checks = new Set(habit.checks ?? []);
  const doneToday = checks.has(today);
  const optional = isOptional(habit);
  const paused = isPaused(habit, today);
  const plan = planOn(habit, today);
  const streak = habitStreak(habit, today);
  // This week, Monday first. Days that haven't happened yet can't be checked.
  const monday = startOfWeek(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  // An optional habit has no streak to protect: it just shows how often you did it this week.
  const thisWeek = week.filter((d) => checks.has(d)).length;
  const check = (day: string) => {
    if (justHeld()) return;
    toggleHabit(habit.id, day);
  };

  return (
    <Press
      scaleTo={0.985}
      onPress={() => {
        if (justHeld()) return;
        router.push({ pathname: '/habit/[id]', params: { id: habit.id } });
      }}
      style={{
        padding: 16,
        borderRadius: 18,
        backgroundColor: c.surface,
        borderWidth: 1,
        borderColor: doneToday ? alpha(accent, 0.45) : c.border,
        gap: 14,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          {habit.emoji ? <Text style={{ fontSize: 24 }}>{habit.emoji}</Text> : <Ionicons name="repeat" size={20} color={c.textDim} />}
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="title" numberOfLines={1}>
            {habit.title || 'Untitled habit'}
          </Txt>
          {paused ? (
            <Txt variant="small" color={c.textDim} style={{ marginTop: 2 }}>
              {streak && !optional ? `Paused · ${streak}-day streak kept` : 'Paused'}
            </Txt>
          ) : optional ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
              <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: c.surface3 }}>
                <Text style={{ fontFamily: fonts.mono, fontSize: 8.5, letterSpacing: 1, color: c.textDim }}>OPTIONAL</Text>
              </View>
              <Txt variant="small" color={thisWeek ? c.text : c.textDim}>
                {thisWeek ? `${thisWeek} this week` : 'Not this week'}
              </Txt>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
              <Ionicons name="flame" size={12} color={streak ? accent : c.textFaint} />
              <Txt variant="small" color={streak ? c.text : c.textDim} numberOfLines={2} style={{ flex: 1 }}>
                {streak ? `${streak}-day streak` : 'No streak yet'}
                {plan.length < EVERY_DAY.length ? <Text style={{ color: c.textDim }}> · {daysLabel(plan)}</Text> : null}
              </Txt>
            </View>
          )}
        </View>
        <Pressable
          hitSlop={8}
          onPress={() => {
            if (!paused) return check(today);
            if (!justHeld()) resumeHabit(habit.id);
          }}
          accessibilityRole={paused ? 'button' : 'checkbox'}
          accessibilityState={paused ? undefined : { checked: doneToday }}
          accessibilityLabel={paused ? `Resume ${habit.title}` : `${habit.title}, today`}
          style={{
            width: 46,
            height: 46,
            borderRadius: 14,
            borderWidth: 2,
            borderColor: doneToday && !paused ? accent : c.borderStrong,
            backgroundColor: doneToday && !paused ? accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {paused ? (
            <Ionicons name="play" size={20} color={c.text} />
          ) : (
            <Ionicons name="checkmark-sharp" size={24} color={doneToday ? onAccent : c.textFaint} />
          )}
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {week.map((d) => {
          const on = checks.has(d);
          const future = d > today;
          const off = !on && !optional && !isScheduled(habit, d);
          return (
            <Pressable
              key={d}
              hitSlop={4}
              disabled={future}
              onPress={() => check(d)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: future }}
              accessibilityLabel={`${niceLabel(d, today)}${off ? ', day off' : ''}`}
              style={{ alignItems: 'center', gap: 5, opacity: future ? 0.35 : 1 }}
            >
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9,
                  backgroundColor: on ? accent : off ? 'transparent' : c.surface3,
                  borderWidth: d === today ? 1.5 : off ? 1 : 0,
                  borderColor: d === today ? c.text : c.borderStrong,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {on ? <Ionicons name="checkmark-sharp" size={15} color={onAccent} /> : null}
              </View>
              <Txt variant="label" style={{ fontSize: 9 }} color={d === today ? c.text : c.textFaint}>
                {weekdayShort(d).charAt(0)}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </Press>
  );
});
