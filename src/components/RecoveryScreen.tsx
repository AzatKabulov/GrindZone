import { useState } from 'react';
import { View } from 'react-native';

import { confirm } from '@/lib/confirm';
import { useData } from '@/store/data';
import { useFocus } from '@/store/focus';
import { useSettings } from '@/store/settings';
import { setAside, useLoadFailures } from '@/store/storage';
import { useTheme } from '@/theme';
import { Button, Txt } from './ui';

const reload: Record<string, () => unknown> = {
  'gz-data': () => useData.persist.rehydrate(),
  'gz-settings': () => useSettings.persist.rehydrate(),
  'gz-focus': () => useFocus.persist.rehydrate(),
};

/** Shown instead of the app when saved data can't be read. Nothing on the device is overwritten meanwhile. */
export function RecoveryScreen() {
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = async (fresh: boolean) => {
    if (fresh) {
      const sure = await confirm({
        title: 'Start fresh?',
        message: 'The app opens empty. If you have an account, everything that was backed up comes back after signing in. Changes that were only on this device will be gone from the app.',
        ok: 'Start fresh',
      });
      if (!sure) return;
    }
    setBusy(true);
    setMessage(null);
    try {
      for (const name of Object.keys(useLoadFailures.getState())) {
        if (fresh) await setAside(name);
        await reload[name]?.();
      }
      if (Object.keys(useLoadFailures.getState()).length) setMessage("Still can't read it. Restarting the phone or freeing up some space may help.");
    } catch {
      setMessage("That didn't work. Free up some space on the phone and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, padding: 28, justifyContent: 'center', gap: 14 }}>
      <Txt variant="display">{"CAN'T OPEN YOUR DATA"}</Txt>
      <Txt variant="body" color={c.textDim}>
        The phone could not read what the app has saved. Nothing has been changed or deleted.
      </Txt>
      {message ? (
        <Txt variant="small" color={c.danger}>
          {message}
        </Txt>
      ) : null}
      <Button label={busy ? 'STAND BY…' : 'TRY AGAIN'} icon="refresh" onPress={() => void load(false)} disabled={busy} style={{ marginTop: 10 }} />
      <Button label="START FRESH" variant="outline" onPress={() => void load(true)} disabled={busy} />
    </View>
  );
}
