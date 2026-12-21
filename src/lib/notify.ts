import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Local notifications for the focus timer, so you hear about it even with the phone locked.
 * While the app is open the timer screen handles it, so banners are suppressed in the foreground.
 */

let ready = false;
/** Goes up on every cancel, so a schedule that's still waiting (for permission, say) knows it's outdated. */
let generation = 0;

function setup() {
  if (ready || Platform.OS === 'web') return;
  ready = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function allowed(): Promise<boolean> {
  try {
    const cur = await Notifications.getPermissionsAsync();
    if (cur.granted) return true;
    if (!cur.canAskAgain) return false;
    const req = await Notifications.requestPermissionsAsync();
    return req.granted;
  } catch {
    return false;
  }
}

/** Cancels every alert, including ones scheduled before the app was last closed. */
export async function cancelFocusAlerts() {
  if (Platform.OS === 'web') return;
  generation++;
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
}

/** Schedule the timer's alerts (epoch ms), replacing any earlier ones. */
export async function scheduleFocusAlerts(alerts: { at: number; title: string; body: string }[]) {
  if (Platform.OS === 'web') return;
  setup();
  const cancelled = cancelFocusAlerts();
  const mine = generation;
  await cancelled;
  if (!(await allowed())) return;
  for (const a of alerts) {
    if (mine !== generation) return;
    if (a.at <= Date.now() + 1000) continue;
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: { title: a.title, body: a.body, sound: true },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(a.at) },
      });
      // Paused while this one was being scheduled: the cancel came too early to catch it.
      if (mine !== generation) await Notifications.cancelScheduledNotificationAsync(id);
    } catch {
      // Notifications are a bonus; the in-app timer still works without them.
    }
  }
}
