import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';

import type { IconName } from './ui';

/** Icons Ionicons draws badly: its `pin` looks like a map marker, so pinning gets a real pushpin. */
export type GlyphName = IconName | 'pushpin' | 'pushpin-outline';

// Material Icons "push_pin" (Apache 2.0), 24×24.
const FILLED =
  'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z';
const OUTLINE =
  'M14 4v5c0 1.12.37 2.16 1 3H9c.65-.86 1-1.9 1-3V4h4m3-2H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3V4h1c.55 0 1-.45 1-1s-.45-1-1-1z';

/** Any icon in the app: an Ionicon, or one of ours. */
export function Glyph({ name, size, color }: { name: GlyphName; size: number; color: string }) {
  if (name === 'pushpin' || name === 'pushpin-outline') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" style={{ transform: [{ rotate: '40deg' }] }}>
        <Path d={name === 'pushpin' ? FILLED : OUTLINE} fill={color} />
      </Svg>
    );
  }
  return <Ionicons name={name} size={size} color={color} />;
}
