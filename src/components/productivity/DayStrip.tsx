import { useEffect, useRef } from 'react';
import { ScrollView, Text, useWindowDimensions, type ScrollViewInstance } from 'react-native';

import { MiniRing } from '@/components/productivity/MiniRing';
import { Press } from '@/components/ui';
import { addDays, dayNum, diffDays, weekday } from '@/lib/date';
import { alpha, fonts, useTheme } from '@/theme';

const ITEM = 46;
const GAP = 6;

/**
 * The last weeks as a row of little rings, newest on the right: tap a day to rate it.
 * A day that already has a rating shows it as a filled ring.
 */
export function DayStrip({
  selected,
  today,
  ratings,
  onSelect,
  weeks = 6,
}: {
  selected: string;
  today: string;
  ratings: Record<string, number>;
  onSelect: (day: string) => void;
  weeks?: number;
}) {
  const { c, accent } = useTheme();
  const { width } = useWindowDimensions();
  const ref = useRef<ScrollViewInstance>(null);
  const first = [addDays(today, -(weeks * 7 - 1)), selected].sort()[0];
  const list = Array.from({ length: diffDays(first, today) + 1 }, (_, i) => addDays(first, i));

  // Keep the selected day in the middle of the strip (no animation the first time).
  const index = diffDays(first, selected);
  const placed = useRef(false);
  useEffect(() => {
    const x = Math.max(0, index * (ITEM + GAP) - (width - 40 - ITEM) / 2);
    ref.current?.scrollTo({ x, animated: placed.current });
    placed.current = true;
  }, [index, width]);

  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: GAP, paddingHorizontal: 20 }}
      style={{ flexGrow: 0 }}
    >
      {list.map((k) => {
        const on = k === selected;
        const isToday = k === today;
        const v = ratings[k] ?? null;
        return (
          <Press
            key={k}
            scaleTo={0.92}
            tapHaptic
            onPress={() => onSelect(k)}
            accessibilityLabel={`${k}${v === null ? ', not rated' : `, ${v} percent`}`}
            style={{
              width: ITEM,
              alignItems: 'center',
              gap: 7,
              paddingTop: 9,
              paddingBottom: 8,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: on ? alpha(accent, 0.7) : 'transparent',
              backgroundColor: on ? alpha(accent, 0.1) : 'transparent',
            }}
          >
            <Text style={{ fontFamily: fonts.mono, fontSize: 9, lineHeight: 12, letterSpacing: 1, color: on ? accent : c.textDim }}>{weekday(k).charAt(0)}</Text>
            <MiniRing value={v} size={34} stroke={4} color={accent} track={isToday ? c.borderStrong : c.surface3} halo={alpha(accent, 0.1)} duration={500}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 16, color: on || isToday ? c.text : v === null ? c.textDim : c.text }}>{dayNum(k)}</Text>
            </MiniRing>
          </Press>
        );
      })}
    </ScrollView>
  );
}
