import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { StateStorage } from 'zustand/middleware';

/** Saved stores that couldn't be read when the app started (see RecoveryScreen). */
export const useLoadFailures = create<Record<string, true>>(() => ({}));

/**
 * AsyncStorage that refuses to write until the saved copy has been read successfully. Without this,
 * one failed read leaves the store empty and the next save replaces everything on disk with nothing.
 */
export function safeStorage(name: string) {
  let loaded = false;
  const storage: StateStorage = {
    getItem: (key) => AsyncStorage.getItem(key),
    setItem: async (key, value) => {
      if (loaded) await AsyncStorage.setItem(key, value);
    },
    removeItem: (key) => AsyncStorage.removeItem(key),
  };
  /** Call when the store has finished loading. Returns whether it worked. */
  const settle = (error: unknown): boolean => {
    loaded = !error;
    useLoadFailures.setState(
      (failed) => {
        const next = { ...failed };
        if (error) next[name] = true;
        else delete next[name];
        return next;
      },
      true,
    );
    return loaded;
  };
  return { storage, settle };
}

/** Put unreadable data aside (under a new key) so the store can start empty without destroying it. */
export async function setAside(name: string) {
  const raw = await AsyncStorage.getItem(name).catch(() => null);
  if (raw) await AsyncStorage.setItem(`${name}-backup-${Date.now()}`, raw);
  await AsyncStorage.removeItem(name);
}
