import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { Easing, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { Display } from '@/components/Display';
import { cellPosition, GRID_GAP, MonthGrid, MonthHeader, shiftMonth, useCellSize } from '@/components/MonthCalendar';
import { MiniRing } from '@/components/productivity/MiniRing';
import { Card, Press, Section, Txt } from '@/components/ui';
import { dayNum, monthShort, weekday } from '@/lib/date';
import { verdict } from '@/lib/dial';
import { haptic } from '@/lib/haptics';
import { useToday } from '@/lib/useToday';
import { useData } from '@/store/data';
import { productivityByDay, productivityMonth } from '@/store/selectors';
import { alpha, fonts, useTheme } from '@/theme';

const BUBBLE_W = 184;
const BUBBLE_H = 78;
const SHOW_MS = 4500;

/**
 * The month on Today, one ring per day: the ring fills as far as that day's productivity rating,
 * in your accent colour. Tap (or hold) a day and a bubble opens on it with the exact percentage;
 * tap the bubble to change that day's rating.
 */
export function ProductivityMonth() {
  const { c, accent } = useTheme();
  const days = useData((s) => s.days);
  const ratings = useMemo(() => productivityByDay(days), [days]);
  const today = useToday();
  // null = this month, whichever that is by now
  const [picked, setPicked] = useState<string | null>(null);
  const thisMonth = today.slice(0, 7);
  const month = picked ?? thisMonth;
  const [open, setOpen] = useState<string | null>(null);
  // Inside the screen padding (20 + 20) and the card padding (16 + 16) and border (1 + 1).
  const size = useCellSize(40 + 34);
  const gridW = size * 7 + GRID_GAP * 6;
  const stats = productivityMonth(ratings, month);

  // The bubble closes by itself.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [open]);

  const show = (k: string, held: boolean) => {
    if (k > today) return;
    if (held) haptic.medium();
    else haptic.tap();
    setOpen((cur) => (held || cur !== k ? k : null));
  };
  const edit = (k: string) => {
    setOpen(null);
    router.push({ pathname: '/productivity', params: { date: k } });
  };
  const shift = (n: number) => {
    setOpen(null);
    const next = shiftMonth(month, n);
    setPicked(next === thisMonth ? null : next);
  };

  const at = open && open.startsWith(month) ? cellPosition(month, open, size) : null;

  return (
    <View style={{ marginTop: 24 }}>
      <Section label="PRODUCTIVITY" action={ratings[today] === undefined ? 'RATE TODAY' : 'OPEN'} onAction={() => edit(today)} style={{ marginBottom: 10 }} />
      <Card style={{ gap: 12 }}>
        <MonthHeader month={month} onShift={shift} canNext={month < thisMonth} />
        <View style={{ alignSelf: 'center', width: gridW }}>
          <MonthGrid
            month={month}
            size={size}
            renderDay={(k) => (
              <DayCell
                day={k}
                size={size}
                value={ratings[k] ?? null}
                isToday={k === today}
                future={k > today}
                selected={k === open}
                delay={(dayNum(k) - 1) * 14}
                onPress={() => show(k, false)}
                onHold={() => show(k, true)}
              />
            )}
          />
          {open && at ? <Bubble key={open} day={open} value={ratings[open] ?? null} x={at.x} y={at.y} row={at.row} size={size} gridW={gridW} onEdit={() => edit(open)} /> : null}
        </View>

        {stats.rated ? (
          <View style={{ flexDirection: 'row', gap: 12, paddingTop: 4 }}>
            <Stat label="AVERAGE" value={`${stats.avg}%`} />
            <Stat label="RATED" value={`${stats.rated} ${stats.rated === 1 ? 'DAY' : 'DAYS'}`} />
            <Stat label="BEST" value={`${stats.best?.value}%`} note={stats.best ? `${dayNum(stats.best.day)} ${monthShort(stats.best.day)}` : undefined} />
          </View>
        ) : (
          <Txt variant="small" color={c.textFaint} style={{ textAlign: 'center' }}>
            Rate a day and its ring fills in. <Text style={{ color: accent }}>The fuller, the better.</Text>
          </Txt>
        )}
      </Card>
    </View>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Txt variant="h2" style={{ fontSize: 22 }}>
        {value}
      </Txt>
      <Txt variant="label" style={{ fontSize: 8.5 }}>
        {note ? `${label} · ${note}` : label}
      </Txt>
    </View>
  );
}

function DayCell({
  day,
  size,
  value,
  isToday,
  future,
  selected,
  delay,
  onPress,
  onHold,
}: {
  day: string;
  size: number;
  value: number | null;
  isToday: boolean;
  future: boolean;
  selected: boolean;
  delay: number;
  onPress: () => void;
  onHold: () => void;
}) {
  const { c, accent } = useTheme();
  const s = useSharedValue(1);
  useEffect(() => {
    s.set(withSpring(selected ? 1.16 : 1, { damping: 13, stiffness: 300 }));
  }, [selected, s]);
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));

  return (
    <Press
      scaleTo={0.9}
      disabled={future}
      onPress={onPress}
      onLongPress={onHold}
      delayLongPress={260}
      accessibilityLabel={`${weekday(day)} ${dayNum(day)} ${monthShort(day)}: ${value === null ? 'not rated' : `${value} percent`}`}
      style={{ width: size, height: size, opacity: future ? 0.35 : 1 }}
    >
      <Animated.View style={lift}>
        {selected ? <View style={{ position: 'absolute', left: -3, top: -3, right: -3, bottom: -3, borderRadius: size, backgroundColor: alpha(accent, 0.18) }} /> : null}
        <MiniRing value={value} size={size} stroke={Math.max(3, Math.round(size * 0.11))} color={accent} track={isToday ? c.borderStrong : c.surface3} halo={alpha(accent, 0.08)} delay={delay}>
          <Text
            style={{
              fontFamily: isToday ? fonts.bold : fonts.semibold,
              fontSize: size < 38 ? 11.5 : 13,
              lineHeight: 17,
              color: isToday ? accent : value === null ? c.textDim : c.text,
            }}
          >
            {dayNum(day)}
          </Text>
        </MiniRing>
      </Animated.View>
    </Press>
  );
}

/** The bubble that opens on a day: a bigger ring with the percentage, the date and a word for the day. */
function Bubble({ day, value, x, y, row, size, gridW, onEdit }: { day: string; value: number | null; x: number; y: number; row: number; size: number; gridW: number; onEdit: () => void }) {
  const { c, accent, isDark } = useTheme();
  const below = row === 0; // the top row has no room above it
  const left = Math.max(0, Math.min(gridW - BUBBLE_W, x + size / 2 - BUBBLE_W / 2));
  const top = below ? y + size + 9 : y - BUBBLE_H - 9;
  const caret = x + size / 2 - left - 7;
  const bg = isDark ? '#17140F' : '#FFFFFF';
  const edge = alpha(accent, 0.5);
  return (
    <Animated.View
      entering={FadeInDown.duration(170).easing(Easing.out(Easing.cubic)).withInitialValues({ transform: [{ translateY: below ? -10 : 10 }] })}
      exiting={FadeOut.duration(110)}
      style={{
        position: 'absolute',
        left,
        top,
        width: BUBBLE_W,
        height: BUBBLE_H,
        zIndex: 20,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: edge,
        backgroundColor: bg,
        shadowColor: isDark ? accent : '#000',
        shadowOpacity: isDark ? 0.32 : 0.16,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 8 },
        elevation: 8,
      }}
    >
      <Press
        onPress={onEdit}
        scaleTo={0.97}
        accessibilityLabel={value === null ? 'Not rated yet. Open to rate this day' : `${value} percent productive. Open to change`}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 9 }}
      >
        <MiniRing value={value} size={58} stroke={6} color={accent} track={c.surface3} dashedTrack={value === null} halo={alpha(accent, 0.1)} duration={600}>
          {value === null ? (
            <Display size={20} color={c.textFaint} tracking={0}>–</Display>
          ) : (
            <Display size={19} color={c.text} tracking={0}>{`${value}%`}</Display>
          )}
        </MiniRing>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ fontFamily: fonts.mono, fontSize: 10, lineHeight: 13, letterSpacing: 1.4, color: c.textDim }} numberOfLines={1}>
            {weekday(day).slice(0, 3)} {dayNum(day)} {monthShort(day)}
          </Text>
          <Display size={25} fit={BUBBLE_W - 2 - 9 - 58 - 12 - 9} color={value === null ? c.textDim : accent}>
            {value === null ? 'NOT RATED' : verdict(value)}
          </Display>
          <Text style={{ fontFamily: fonts.mono, fontSize: 9, lineHeight: 12, letterSpacing: 1.2, color: c.textFaint }}>{value === null ? 'TAP TO RATE ›' : 'TAP TO EDIT ›'}</Text>
        </View>
      </Press>
      {/* little arrow towards the day */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: caret,
          width: 12,
          height: 12,
          backgroundColor: bg,
          transform: [{ rotate: '45deg' }],
          ...(below
            ? { top: -7, borderLeftWidth: 1, borderTopWidth: 1 }
            : { bottom: -7, borderRightWidth: 1, borderBottomWidth: 1 }),
          borderColor: edge,
        }}
      />
    </Animated.View>
  );
}
