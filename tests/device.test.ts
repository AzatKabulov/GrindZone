import { addDays, dateKey } from '@/lib/date';
import { launch, local, saveData, setUp, sleep } from './app';

const now = new Date().toISOString();
const task = { id: 't', title: 'keep me', created_at: now, updated_at: now, deleted: false };

describe('saved data that cannot be read', () => {
  test('is never overwritten, and is back after trying again', async () => {
    setUp({ signedIn: false });
    saveData({ tasks: { t: task } });
    const saved = globalThis.disk.get('gz-data');
    globalThis.failReads.add('gz-data');
    const app = await launch();
    expect(app.useData.getState().hydrated).toBe(false);
    app.useData.getState().create('tasks', { title: 'must not be written' });
    await sleep(20);
    expect(globalThis.disk.get('gz-data')).toBe(saved);

    globalThis.failReads.clear();
    await app.useData.persist.rehydrate();
    expect(app.useLoadFailures.getState()).toEqual({});
    expect(app.useData.getState().hydrated).toBe(true);
    expect(local(app, 'tasks')).toEqual(['keep me']);
  });

  test('is put aside when you start fresh', async () => {
    setUp({ signedIn: false });
    globalThis.disk.set('gz-data', '{ broken');
    const app = await launch();
    expect(app.useLoadFailures.getState()).toEqual({ 'gz-data': true });
    await app.setAside('gz-data');
    await app.useData.persist.rehydrate();
    expect(app.useData.getState().hydrated).toBe(true);
    expect([...globalThis.disk].find(([k]) => k.startsWith('gz-data-backup-'))?.[1]).toBe('{ broken');
  });
});

describe('focus timer', () => {
  const saved = (more: object) =>
    globalThis.disk.set('gz-focus', JSON.stringify({ state: { focusMin: 25, breakMin: 5, phase: 'focus', running: false, endsAt: null, remainingMs: 1_500_000, round: 0, taskId: null, history: {}, ...more }, version: 0 }));

  test('a session that ended while the app was closed counts for the day it ended', async () => {
    setUp({ signedIn: false });
    const endsAt = Date.now() - 30 * 3600_000;
    saved({ running: true, endsAt });
    const app = await launch();
    app.useFocus.getState().tick();
    const day = dateKey(new Date(endsAt));
    expect(app.useFocus.getState()).toMatchObject({ history: { [day]: 1 }, minutes: { [day]: 25 }, running: false });
  });

  test('changing the session length leaves finished focus time alone', async () => {
    setUp({ signedIn: false });
    saved({ history: { '2026-12-01': 2 } });
    const app = await launch();
    app.useFocus.getState().setLengths({ focusMin: 60 });
    expect(app.useFocus.getState().minutes).toEqual({ '2026-12-01': 50 });
  });

  test('pausing after a restart cancels the alerts from before', async () => {
    setUp({ signedIn: false });
    const app = await launch();
    app.useFocus.getState().start();
    await sleep(20);
    expect(globalThis.alerts.size).toBe(2);
    const restarted = await launch();
    restarted.useFocus.getState().pause();
    await sleep(20);
    expect(globalThis.alerts.size).toBe(0);
  });

  test('pausing right after starting leaves no alerts', async () => {
    setUp({ signedIn: false });
    const app = await launch();
    app.useFocus.getState().start();
    app.useFocus.getState().pause();
    await sleep(20);
    expect(globalThis.alerts.size).toBe(0);
  });
});

test('dates: adding days works across months and clock changes', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
  expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
});
