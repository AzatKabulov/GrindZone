import { router } from 'expo-router';
import { Share } from 'react-native';

import { stampLabel } from '@/lib/date';
import { haptic } from '@/lib/haptics';
import { deleteNote, duplicateNote, toggleNotePin } from '@/store/actions';
import type { Note } from '@/store/data';
import { useFx } from '@/store/fx';
import { useMenu } from '@/store/menu';

function shareNote(note: Note) {
  const message = [note.title.trim(), note.body.trim()].filter(Boolean).join('\n\n');
  // Closing the share sheet isn't an error; not having one (some browsers) is.
  Share.share({ message }).catch((e: unknown) => {
    if (!(e instanceof Error && e.name === 'AbortError')) useFx.getState().info('NOT SHARED', "Sharing isn't available here.");
  });
}

/** Press-and-hold menu for a note: edit, pin, copy, share or delete it without opening it. */
export function openNoteMenu(note: Note) {
  haptic.medium();
  const title = note.title.trim();
  const body = note.body.trim();
  useMenu.getState().open({
    kicker: `WRITTEN ${stampLabel(note.created_at)}`,
    title: title || body.split('\n')[0],
    subtitle: title ? body || undefined : body.split('\n').slice(1).join('\n').trim() || undefined,
    actions: [
      { label: 'Edit', icon: 'create-outline', run: () => router.push({ pathname: '/note/[id]', params: { id: note.id } }) },
      { label: note.pinned ? 'Unpin' : 'Pin to top', icon: note.pinned ? 'pushpin-outline' : 'pushpin', run: () => toggleNotePin(note.id) },
      { label: 'Duplicate', icon: 'copy-outline', run: () => duplicateNote(note.id) },
      { label: 'Share or copy', icon: 'share-outline', run: () => shareNote(note) },
      { label: 'Delete', icon: 'trash-outline', danger: true, run: () => deleteNote(note.id) },
    ],
  });
}
