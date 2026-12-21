import { parseReset } from '@/store/passwordReset';
import { AUTH_KEY, launch, local, saveData, setUp, sleep, titles } from './app';
import { login } from './server';

test('leaving offline mode keeps the data, and it joins the account you sign in to', async () => {
  const { server, userId } = setUp({ signedIn: false });
  const app = await launch();
  app.useSettings.getState().set({ guest: true });
  app.useData.getState().create('tasks', { title: 'guest task' });
  app.exitGuest();
  expect(app.useSettings.getState().guest).toBe(false);
  expect(local(app, 'tasks')).toEqual(['guest task']);
  await sleep(20);
  globalThis.disk.set(AUTH_KEY, JSON.stringify(login(userId)));
  const signedIn = await launch();
  await signedIn.syncNow();
  expect(titles(server.rows('tasks'))).toEqual(['guest task']);
});

describe('signing out', () => {
  test('backs up first, then clears the phone', async () => {
    const { server } = setUp();
    const app = await launch();
    app.useData.getState().create('tasks', { title: 'last one' });
    expect(await app.signOut()).toBe('done');
    expect(titles(server.rows('tasks'))).toEqual(['last one']);
    expect(local(app, 'tasks')).toEqual([]);
    expect(app.useAuth.getState().session).toBeNull();
    expect(globalThis.disk.has(AUTH_KEY)).toBe(false);
  });

  test('offline: changes nothing until you agree to lose the changes', async () => {
    const { server } = setUp();
    const app = await launch();
    await app.syncNow();
    server.offline = true;
    app.useData.getState().create('tasks', { title: 'made offline' });
    expect(await app.signOut()).toBe('unsynced');
    expect(local(app, 'tasks')).toEqual(['made offline']);
    expect(app.useAuth.getState().session).not.toBeNull();

    expect(await app.signOut({ discard: true })).toBe('done');
    expect(local(app, 'tasks')).toEqual([]);
    expect(app.useAuth.getState().session).toBeNull();
    expect(globalThis.disk.has(AUTH_KEY)).toBe(false);
  });
});

test('offline with an expired login: opens at once with the saved data', async () => {
  const { server, userId } = setUp();
  globalThis.disk.set(AUTH_KEY, JSON.stringify(login(userId, -600)));
  const now = new Date().toISOString();
  saveData({ ownerId: userId, tasks: { t: { id: 't', title: 'saved', created_at: now, updated_at: now, deleted: false } } });
  server.offline = true;
  const start = Date.now();
  const app = await launch();
  expect(Date.now() - start).toBeLessThan(2500);
  expect(app.currentUserId()).toBe(userId);
  expect(local(app, 'tasks')).toEqual(['saved']);
});

describe('deleting the account', () => {
  test('removes everything on the server and the phone', async () => {
    const { server } = setUp();
    const app = await launch();
    app.useSettings.getState().set({ name: 'Someone' });
    app.useData.getState().create('tasks', { title: 'x' });
    await app.syncNow();
    await app.deleteAccount();
    expect(server.rows('tasks')).toEqual([]);
    expect(local(app, 'tasks')).toEqual([]);
    expect(app.useSettings.getState().name).toBe('');
    expect(app.useAuth.getState().session).toBeNull();
  });

  test('offline: fails and keeps everything', async () => {
    const { server } = setUp();
    const app = await launch();
    app.useData.getState().create('tasks', { title: 'x' });
    server.offline = true;
    await expect(app.deleteAccount()).rejects.toThrow(/network/i);
    expect(local(app, 'tasks')).toEqual(['x']);
    expect(app.useAuth.getState().session).not.toBeNull();
  });
});

test('password reset understands the code, the link and the page the link ends up on', () => {
  expect(parseReset(' 123 456 ')).toEqual({ token: '123456' });
  expect(parseReset('https://x.supabase.co/auth/v1/verify?token=abc123&type=recovery&redirect_to=http://localhost:3000')).toEqual({ token_hash: 'abc123' });
  expect(parseReset('https://mail.example/?u=https%3A%2F%2Fx.supabase.co%2Fauth%2Fv1%2Fverify%3Ftoken%3Dabc123%26type%3Drecovery')).toEqual({ token_hash: 'abc123' });
  expect(parseReset('http://localhost:3000/#access_token=aa&expires_in=3600&refresh_token=rr&type=recovery')).toEqual({ access_token: 'aa', refresh_token: 'rr' });
  expect(parseReset('hello')).toBeNull();
});
