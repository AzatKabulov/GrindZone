import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';

import { addDays, startOfWeek, weekdayShort } from '@/lib/date';
import { toggleHabit } from '@/store/actions';
import type { Habit } from '@/store/data';
import { justHeld } from '@/store/drag';
import { habitRate } from '@/store/habitStats';
import { habitStreak, isOptional } from '@/store/selectors';
import { alpha, fonts, useTheme } from '@/theme';
import { Press, Txt } from './ui';

/**
 * One habit: emoji, title, streak, a big check for today and this week (Mon → Sun) underneath.
 * Press and hold lifts the card so it can be dragged (see ReorderableHabits), so a tap that is really
 * the end of a hold is ignored (`justHeld`).
 */
export const HabitCard = memo(function HabitCard({ habit, today }: { habit: Habit; today: string }) {
  const { c, accent, onAccent } = useTheme();
  const checks = new Set(habit.checks ?? []);
  const doneToday = checks.has(today);
  const optional = isOptional(habit);
  const streak = habitStreak(habit, today);
  // This week, Monday first. Days that haven't happened yet can't be checked.
  const monday = startOfWeek(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  // An optional habit has no streak to protect: it just shows how often you did it this week.
  const thisWeek = optional ? habitRate(habit, monday, addDays(monday, 6), today).done : 0;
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
          {optional ? (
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
              <Txt variant="small" color={streak ? c.text : c.textDim}>
                {streak ? `${streak}-day streak` : 'No streak yet'}
              </Txt>
            </View>
          )}
        </View>
        <Pressable
          hitSlop={8}
          onPress={() => check(today)}
          style={{
            width: 46,
            height: 46,
            borderRadius: 14,
            borderWidth: 2,
            borderColor: doneToday ? accent : c.borderStrong,
            backgroundColor: doneToday ? accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="checkmark-sharp" size={24} color={doneToday ? onAccent : c.textFaint} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {week.map((d) => {
          const on = checks.has(d);
          const future = d > today;
          return (
            <Pressable
              key={d}
              hitSlop={4}
              disabled={future}
              onPress={() => check(d)}
              style={{ alignItems: 'center', gap: 5, opacity: future ? 0.35 : 1 }}
            >
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9,
                  backgroundColor: on ? accent : c.surface3,
                  borderWidth: d === today ? 1.5 : 0,
                  borderColor: c.text,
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
