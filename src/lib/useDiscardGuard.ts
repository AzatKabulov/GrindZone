import { usePreventRemove } from 'expo-router';
import { useState } from 'react';

import { confirm } from './confirm';

/**
 * While `dirty`, closing the screen in any way (✕, swipe down, Android back) asks first.
 * Call the returned function right before leaving on purpose (save, delete).
 */
export function useDiscardGuard(dirty: boolean): () => void {
  const [leaving, setLeaving] = useState(false);
  const disablePrevention = usePreventRemove(dirty && !leaving, async ({ repeat }) => {
    const discard = await confirm({
      title: 'Discard changes?',
      message: "What you changed here isn't saved yet.",
      ok: 'Discard',
      cancel: 'Keep editing',
    });
    if (!discard) return;
    setLeaving(true);
    repeat();
  });
  return () => {
    setLeaving(true);
    disablePrevention();
  };
}
