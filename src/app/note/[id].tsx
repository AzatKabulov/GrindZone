import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, TextInput, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconBtn, Txt } from '@/components/ui';
import { fullStamp, nowIso, stampLabel } from '@/lib/date';
import { deleteNote, toggleNotePin } from '@/store/actions';
import { useData } from '@/store/data';
import { noteEdited } from '@/store/selectors';
import { fonts, useTheme } from '@/theme';

/** Save the text if it changed (which is what moves the note's "edited" date). */
function save(id: string, { title, body }: { title: string; body: string }) {
  const { notes, patch } = useData.getState();
  const cur = notes[id];
  if (!cur || cur.deleted || (title === cur.title && body === cur.body)) return;
  patch('notes', id, { title, body, edited_at: nowIso() });
}

export default function NoteEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useData((s) => s.notes[id]);
  const { c, accent } = useTheme();
  const insets = useSafeAreaInsets();

  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const latest = useRef({ title, body });
  const onTitle = (v: string) => {
    latest.current = { ...latest.current, title: v };
    setTitle(v);
  };
  const onBody = (v: string) => {
    latest.current = { ...latest.current, body: v };
    setBody(v);
  };
  const bodyRef = useRef<TextInputInstance>(null);

  const flush = () => save(id, latest.current);

  // Autosave while typing.
  useEffect(() => {
    const t = setTimeout(flush, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, body]);

  // Save on leave; throw away notes that were never written.
  useEffect(
    () => () => {
      const cur = useData.getState().notes[id];
      if (!cur || cur.deleted) return;
      const { title: t, body: b } = latest.current;
      if (!t.trim() && !b.trim()) useData.getState().remove('notes', id);
      else save(id, latest.current);
    },
    [id],
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace('/notes'));

  if (!note || note.deleted) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bgElevated, padding: 24, paddingTop: 30 }}>
        <Txt variant="h1">NOTE NOT FOUND</Txt>
      </View>
    );
  }

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;

  const del = () => {
    const run = () => {
      save(id, latest.current); // so undo brings back what's on screen
      deleteNote(id);
      close();
    };
    if (Platform.OS === 'web' || (!title.trim() && !body.trim())) return run();
    Alert.alert('Delete note?', title || 'This note will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: run },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bgElevated }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <IconBtn icon="chevron-down" size={36} onPress={close} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt variant="label" numberOfLines={1}>
            EDITED {stampLabel(noteEdited(note))}
          </Txt>
        </View>
        <IconBtn
          icon={note.pinned ? 'pushpin' : 'pushpin-outline'}
          size={36}
          accentFill={note.pinned}
          onPress={() => toggleNotePin(id)}
          label={note.pinned ? 'Unpin note' : 'Pin note to the top'}
        />
        <IconBtn icon="trash-outline" size={36} onPress={del} label="Delete note" />
      </View>
      <ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: insets.bottom + 60 }}
        keyboardShouldPersistTaps="handled"
      >
        <Txt variant="label" style={{ marginBottom: 6 }}>
          WRITTEN {fullStamp(note.created_at)}
        </Txt>
        <TextInput
          value={title}
          onChangeText={onTitle}
          placeholder="Title"
          placeholderTextColor={c.textFaint}
          selectionColor={accent}
          autoFocus={!note.title && !note.body}
          multiline
          submitBehavior="submit"
          returnKeyType="next"
          onSubmitEditing={() => bodyRef.current?.focus()}
          style={{ fontFamily: fonts.bold, fontSize: 27, lineHeight: 33, color: c.text, paddingVertical: 4 }}
        />
        <View style={{ height: 2, width: 36, backgroundColor: accent, marginVertical: 14, borderRadius: 1 }} />
        <TextInput
          ref={bodyRef}
          value={body}
          onChangeText={onBody}
          placeholder="Write it down. Lessons, plans, ideas, reflections…"
          placeholderTextColor={c.textFaint}
          selectionColor={accent}
          multiline
          scrollEnabled={false}
          style={{ fontFamily: fonts.body, fontSize: 16.5, lineHeight: 26, color: c.text, minHeight: 300, textAlignVertical: 'top' }}
        />
      </ScrollView>
      <View style={{ position: 'absolute', right: 20, bottom: insets.bottom + 12 }} pointerEvents="none">
        <Txt variant="label" color={c.textFaint}>
          {words} WORDS
        </Txt>
      </View>
    </View>
  );
}
