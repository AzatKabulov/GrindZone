import { Pressable, Text, View } from 'react-native';

import { haptic } from '@/lib/haptics';
import { daysLabel, EVERY_DAY, WEEKDAYS, WEEKENDS } from '@/store/habits';
import { fonts, useTheme } from '@/theme';
import { Chip } from './ui';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const PRESETS = [EVERY_DAY, WEEKDAYS, WEEKENDS];

/** Pick weekdays (0 = Monday … 6 = Sunday): a preset, or tap single days. At least one stays on. */
export function DaysPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  const { c, accent, onAccent } = useTheme();
  const label = daysLabel(value);
  const toggle = (d: number) => {
    const next = value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => a - b);
    if (!next.length) return haptic.warning();
    haptic.tap();
    onChange(next);
  };
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {PRESETS.map((days) => (
          <Chip key={daysLabel(days)} label={daysLabel(days).toUpperCase()} active={label === daysLabel(days)} onPress={() => onChange(days)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {LETTERS.map((l, d) => {
          const on = value.includes(d);
          return (
            <Pressable
              key={d}
              onPress={() => toggle(d)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={daysLabel([d])}
              style={{
                flex: 1,
                height: 42,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? accent : c.surface2,
                borderWidth: 1,
                borderColor: on ? accent : c.border,
              }}
            >
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: on ? onAccent : c.textDim }}>{l}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
