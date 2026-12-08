import { AppState } from 'react-native';
import { create } from 'zustand';

import { todayKey } from './date';

/*
 * "Today" for screens that stay mounted (tabs): the date key changes by itself at midnight and when the
 * app comes back to the foreground. Without this, a screen left open overnight keeps showing yesterday as
 * today, and tapping a habit's check would be saved on the wrong day. One timer for the whole app.
 */
const useDay = create<{ day: string }>(() => ({ day: todayKey() }));

const refresh = () => {
  const day = todayKey();
  if (useDay.getState().day !== day) useDay.setState({ day });
};

setInterval(refresh, 20_000);
AppState.addEventListener('change', (state) => {
  if (state === 'active') refresh();
});

export const useToday = (): string => useDay((s) => s.day);
