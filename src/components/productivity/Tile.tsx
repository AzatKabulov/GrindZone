import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Text, View } from 'react-native';

import { Display } from '@/components/Display';
import { MiniRing } from '@/components/productivity/MiniRing';
import { Press } from '@/components/ui';
import { useToday } from '@/lib/useToday';
import { useData } from '@/store/data';
import { productivityByDay } from '@/store/selectors';
import { alpha, fonts, useTheme } from '@/theme';

/**
 * Today's productivity in the day card: a ring with the percentage in it (or a dotted ring with a "+"
 * until you've rated the day). Tap to open the dial.
 */
export function ProductivityTile() {
  const { c, accent } = useTheme();
  const days = useData((s) => s.days);
  const today = useToday();
  const value = useMemo(() => productivityByDay(days)[today] ?? null, [days, today]);
  return (
    <Press
      onPress={() => router.push('/productivity')}
      tapHaptic
      scaleTo={0.94}
      accessibilityLabel={value === null ? "Rate today's productivity" : `Today's productivity: ${value} percent`}
      style={{ alignItems: 'center', gap: 7 }}
    >
      <MiniRing value={value} size={62} stroke={7} color={accent} track={value === null ? c.borderStrong : c.surface3} dashedTrack={value === null} halo={alpha(accent, 0.1)}>
        {value === null ? (
          <Ionicons name="add" size={24} color={accent} />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 1 }}>
            <Display size={25} color={c.text} tracking={0}>{String(value)}</Display>
            <Display size={11} color={c.textDim} tracking={0}>%</Display>
          </View>
        )}
      </MiniRing>
      <Text style={{ fontFamily: fonts.mono, fontSize: 8.5, lineHeight: 11, letterSpacing: 1.2, color: c.textDim }}>PRODUCTIVITY</Text>
    </Press>
  );
}
