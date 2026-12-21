import { Alert, Platform } from 'react-native';

/** Ask before doing something that can't be undone. Resolves true when confirmed. */
export function confirm({ title, message, ok, cancel = 'Cancel' }: { title: string; message: string; ok: string; cancel?: string }): Promise<boolean> {
  // React Native's Alert does nothing on the web.
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: cancel, style: 'cancel', onPress: () => resolve(false) },
        { text: ok, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}
