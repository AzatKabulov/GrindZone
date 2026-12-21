import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';

import { AUTH_STORAGE_KEY, supabase } from '@/lib/supabase';

interface AuthState {
  session: Session | null;
  ready: boolean;
}

export const useAuth = create<AuthState>(() => ({ session: null, ready: false }));

/** The login saved on this device, read directly: asking the client first tries to renew an expired one over the network. */
async function savedSession(): Promise<Session | null> {
  try {
    const s = JSON.parse((await AsyncStorage.getItem(AUTH_STORAGE_KEY)) ?? 'null') as Session | null;
    return s?.access_token && s.refresh_token && s.user?.id ? s : null;
  } catch {
    return null;
  }
}

let started = false;
/** A sign-out that's still finishing in the background. */
let ending: Promise<void> | null = null;

export function startAuth() {
  if (started) return;
  started = true;
  let signedOut = false;
  supabase.auth.onAuthStateChange((event, session) => {
    if (session) {
      if (!ending) useAuth.setState({ session, ready: true });
    } else if (event === 'SIGNED_OUT') {
      // The only event that means "logged out". Others come without a session when the login just couldn't
      // be renewed (offline): you stay signed in and keep working with the data on the device.
      signedOut = true;
      useAuth.setState({ session: null, ready: true });
    }
  });
  void savedSession().then((saved) => {
    if (useAuth.getState().ready) return;
    useAuth.setState({ session: signedOut ? null : saved, ready: true });
  });
}

export const currentUserId = () => useAuth.getState().session?.user.id ?? null;

/** Sign out on this device only. Never waits long for the network, so it works offline too. */
export async function endSession() {
  const done = supabase.auth
    .signOut({ scope: 'local' })
    .then(
      () => {},
      () => {},
    )
    .finally(() => {
      ending = null;
    });
  ending = done;
  await Promise.race([done, new Promise((r) => setTimeout(r, 4000))]);
  await AsyncStorage.removeItem(AUTH_STORAGE_KEY).catch(() => {});
  useAuth.setState({ session: null });
}

/** Wait for an earlier sign-out before signing in, or it would end the new session. */
export const sessionEnded = async () => {
  await ending;
};
