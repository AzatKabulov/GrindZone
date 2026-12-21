import { randomUUID } from 'crypto';

import { launch, local, saveData, setUp, sleep, titles } from './app';

const old = (ms = 3600_000) => new Date(Date.now() - ms).toISOString();
const habitRow = (user_id: string, checks: string[], more = {}) => ({
  id: randomUUID(), user_id, title: 'Read', emoji: '', checks, sort_order: 1, optional: false, created_at: old(), updated_at: old(), deleted: false, ...more,
});

test('a change is sent with one request, and fetching waits', async () => {
  const { server } = setUp();
  const app = await launch();
  await app.syncNow();
  server.log.length = 0;
  app.useData.getState().create('tasks', { title: 'one' });
  await sleep(1500);
  expect(server.log).toEqual(['POST tasks']);
  expect(titles(server.rows('tasks'))).toEqual(['one']);
  expect(app.unsyncedCount()).toBe(0);
});

test('changes from another phone arrive, and the newest edit wins', async () => {
  const { server, userId } = setUp();
  const app = await launch();
  const t = app.useData.getState().create('tasks', { title: 'mine' });
  await app.syncNow();
  server.write('tasks', { ...server.rows('tasks')[0], title: 'theirs', updated_at: new Date(Date.now() + 1000).toISOString() });
  server.write('notes', { id: randomUUID(), user_id: userId, title: 'new note', body: '', updated_at: old() });
  await app.syncNow();
  expect(app.useData.getState().tasks[t.id].title).toBe('theirs');
  expect(local(app, 'notes')).toEqual(['new note']);
});

test('an edit older than the server version is replaced by that version', async () => {
  const { server } = setUp();
  const app = await launch();
  const t = app.useData.getState().create('tasks', { title: 'first' });
  await app.syncNow();
  app.useData.getState().patch('tasks', t.id, { title: 'older' });
  server.write('tasks', { ...server.rows('tasks')[0], title: 'newer', updated_at: new Date(Date.now() + 60_000).toISOString() });
  await app.syncNow(false);
  expect(app.useData.getState().tasks[t.id].title).toBe('newer');
  expect(app.unsyncedCount()).toBe(0);
});

test('one bad row does not hold up the others, and is named', async () => {
  const { server, userId } = setUp();
  server.write('notes', { id: randomUUID(), user_id: userId, title: 'from the other phone', body: '', updated_at: old() });
  const app = await launch();
  const { create, patch } = app.useData.getState();
  for (let i = 0; i < 5; i++) create('goals', { title: `goal ${i}` });
  const bad = create('goals', { title: 'broken \u0000' });
  create('tasks', { title: 'good task' });
  await app.syncNow();
  expect(server.rows('goals')).toHaveLength(5);
  expect(titles(server.rows('tasks'))).toEqual(['good task']);
  expect(local(app, 'notes')).toEqual(['from the other phone']);
  expect(app.useSync.getState().status).toBe('error');
  expect(app.useSync.getState().error).toContain('The goal “broken');

  // It isn't sent over and over, but goes up once it's fixed.
  server.log.length = 0;
  await app.syncNow(false);
  expect(server.log).toEqual([]);
  patch('goals', bad.id, { title: 'fixed' });
  await app.syncNow(false);
  expect(server.rows('goals')).toHaveLength(6);
  expect(app.useSync.getState()).toMatchObject({ status: 'idle', error: null });
});

test('habits saved by an old version (without "optional") sync again', async () => {
  const { server, userId } = setUp();
  const id = randomUUID();
  saveData({ ownerId: userId, dirty: { [`habits:${id}`]: true }, habits: { [id]: { id, title: 'Old', emoji: '', checks: ['2026-12-01'], sort_order: 1, created_at: old(), updated_at: old(), deleted: false } } });
  const app = await launch();
  await app.syncNow();
  expect(server.rows('habits')).toMatchObject([{ title: 'Old', optional: false, checks: ['2026-12-01'] }]);
  expect(app.useSync.getState().status).toBe('idle');
});

describe('habit ticks from two phones', () => {
  test('are merged day by day, also right after updating the app', async () => {
    const { server, userId } = setUp();
    const row = habitRow(userId, ['2026-12-17', '2026-12-18']);
    server.write('habits', row);
    const { user_id, ...mine } = row;
    saveData({ ownerId: userId, habits: { [row.id]: mine } });
    const app = await launch();
    // This phone: +19, -17. The other one: +20.
    app.toggleHabit(row.id, '2026-12-19');
    app.toggleHabit(row.id, '2026-12-17');
    server.write('habits', { ...row, title: 'Read more', checks: ['2026-12-17', '2026-12-18', '2026-12-20'], updated_at: old(-60_000) });
    await app.syncNow();
    const merged = ['2026-12-18', '2026-12-19', '2026-12-20'];
    expect(server.rows('habits')[0]).toMatchObject({ checks: merged, title: 'Read more' });
    expect(app.useData.getState().habits[row.id].checks).toEqual(merged);
    expect(app.unsyncedCount()).toBe(0);
  });

  test('are merged on a phone coming from the version before (saved data v5)', async () => {
    const { server, userId } = setUp();
    const row = habitRow(userId, ['2026-12-17', '2026-12-18'], { schedule: [] });
    server.write('habits', row);
    const { user_id, ...mine } = row;
    saveData({ ownerId: userId, habits: { [row.id]: mine }, cursors: { habits: server.rows('habits')[0].server_updated_at } }, 5);
    const app = await launch();
    app.toggleHabit(row.id, '2026-12-17');
    server.write('habits', { ...row, checks: ['2026-12-17', '2026-12-18', '2026-12-20'], updated_at: old(-60_000) });
    await app.syncNow();
    expect(server.rows('habits')[0].checks).toEqual(['2026-12-18', '2026-12-20']);
    expect(app.unsyncedCount()).toBe(0);
  });

  test('pausing on this phone keeps a tick made on the other', async () => {
    const { server } = setUp();
    const app = await launch();
    const h = app.useData.getState().create('habits', { title: 'Train' });
    await app.syncNow();
    server.write('habits', { ...server.rows('habits')[0], checks: ['2026-12-20'], updated_at: new Date().toISOString() });
    await sleep(5);
    app.pauseHabit(h.id);
    await app.syncNow();
    expect(server.rows('habits')[0]).toMatchObject({ checks: ['2026-12-20'], schedule: [{ from: '', days: [] }] });
    expect(app.unsyncedCount()).toBe(0);
  });

  test('survive the other phone saving at the very same moment', async () => {
    const { server } = setUp();
    const app = await launch();
    const h = app.useData.getState().create('habits', { title: 'Train' });
    await app.syncNow();
    app.toggleHabit(h.id, '2026-12-19');
    let once = true;
    server.before = (request) => {
      if (request !== 'PATCH habits' || !once) return;
      once = false;
      server.write('habits', { ...server.rows('habits')[0], checks: ['2026-12-20'], updated_at: new Date().toISOString() });
    };
    await app.syncNow(false);
    expect(server.rows('habits')[0].checks).toEqual(['2026-12-19', '2026-12-20']);
    expect(app.unsyncedCount()).toBe(0);
  });

  test('a tick made while the sync is running is kept and sent next', async () => {
    const { server } = setUp();
    const app = await launch();
    const h = app.useData.getState().create('habits', { title: 'Train' });
    await app.syncNow();
    app.toggleHabit(h.id, '2026-12-19');
    server.before = (request) => {
      if (request !== 'PATCH habits') return;
      server.before = null;
      app.toggleHabit(h.id, '2026-12-20');
    };
    await app.syncNow();
    expect(app.useData.getState().habits[h.id].checks).toEqual(['2026-12-19', '2026-12-20']);
    await app.syncNow();
    expect(server.rows('habits')[0].checks).toEqual(['2026-12-19', '2026-12-20']);
    expect(app.unsyncedCount()).toBe(0);
  });
});

test('new columns the server does not have yet: the rest syncs, and they follow later', async () => {
  const { server } = setUp();
  server.missing = new Set(['habits.schedule', 'notes.edited_at']);
  const app = await launch();
  const h = app.useData.getState().create('habits', { title: 'Train', schedule: [{ from: '', days: [0, 2] }] });
  const n = app.useData.getState().create('notes', { title: 'Note', edited_at: '2026-12-01T10:00:00.000Z' });
  await app.syncNow();
  server.write('habits', { ...server.rows('habits')[0], checks: ['2026-12-20'], updated_at: new Date().toISOString() });
  app.toggleHabit(h.id, '2026-12-19');
  await app.syncNow();
  expect(server.rows('habits')[0].checks).toEqual(['2026-12-19', '2026-12-20']);
  expect(server.rows('notes')).toMatchObject([{ title: 'Note' }]);
  expect(app.useSync.getState().status).toBe('idle');
  expect(app.useData.getState().habits[h.id].schedule).toEqual([{ from: '', days: [0, 2] }]);
  expect(app.useData.getState().notes[n.id].edited_at).toBe('2026-12-01T10:00:00.000Z');

  // Waiting for the migration must not turn into syncing non-stop.
  await sleep(1500);
  server.log.length = 0;
  await sleep(3000);
  expect(server.log).toEqual([]);

  server.missing.clear();
  await app.syncNow();
  expect(server.rows('habits')[0].schedule).toEqual([{ from: '', days: [0, 2] }]);
  expect(server.rows('notes')[0].edited_at).toBe('2026-12-01T10:00:00.000Z');
  expect(app.unsyncedCount()).toBe(0);
});

test('mergeChecks: keeps ticks from both sides, drops only what one side unticked', async () => {
  setUp();
  const { mergeChecks } = await launch();
  expect(mergeChecks(['a', 'c'], ['a', 'b'], ['a'])).toEqual(['a', 'b', 'c']);
  expect(mergeChecks([], ['a', 'b'], ['a'])).toEqual(['b']);
  expect(mergeChecks(['a'], ['b'])).toEqual(['a', 'b']);
});
