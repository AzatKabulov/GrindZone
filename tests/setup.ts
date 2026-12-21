/** The phone's storage. It outlives an app restart (jest.resetModules), like the real one. */
const disk = new Map<string, string>();
Object.assign(globalThis, { disk, failReads: new Set<string>(), alerts: new Map<string, { at: number }>() });

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => {
      if (globalThis.failReads.has(k)) throw new Error('read failed');
      return globalThis.disk.get(k) ?? null;
    },
    setItem: async (k: string, v: string) => void globalThis.disk.set(k, v),
    removeItem: async (k: string) => void globalThis.disk.delete(k),
  },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual('crypto').randomUUID() }));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: () => {},
  getPermissionsAsync: async () => ({ granted: true }),
  SchedulableTriggerInputTypes: { DATE: 'date' },
  scheduleNotificationAsync: async ({ trigger }: { trigger: { date: Date } }) => {
    const id = String(Math.random());
    globalThis.alerts.set(id, { at: trigger.date.getTime() });
    return id;
  },
  cancelScheduledNotificationAsync: async (id: string) => void globalThis.alerts.delete(id),
  cancelAllScheduledNotificationsAsync: async () => globalThis.alerts.clear(),
}));

// The app's background timers shouldn't keep the test run open.
const realInterval = globalThis.setInterval;
globalThis.setInterval = ((...args: Parameters<typeof realInterval>) => {
  const t = realInterval(...args) as unknown as { unref?: () => void };
  t.unref?.();
  return t;
}) as unknown as typeof setInterval;
