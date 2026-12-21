import { useSyncExternalStore } from 'react';
import { AppState, type NativeEventSubscription } from 'react-native';

import { todayKey } from './date';

/** One clock for the whole app, running only while something on screen needs today's date. */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let foreground: NativeEventSubscription | undefined;

const check = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    timer = setInterval(check, 15_000);
    foreground = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearInterval(timer);
    foreground?.remove();
  };
}

/** Today's key (YYYY-MM-DD). Re-renders when the day changes, also after a night in the background. */
export const useToday = () => useSyncExternalStore(subscribe, todayKey, todayKey);
