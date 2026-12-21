import { FakeServer, login } from './server';

export const AUTH_KEY = 'sb-qcsaphbfgmcnfpdcvsht-auth-token';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let server = new FakeServer();
let running: App | null = null;

// Ends the sync that may still be going on, so it can't reach into the next test.
afterEach(() => running?.useAuth.setState({ session: null }));

export async function until(ok: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await sleep(10);
  }
}

/** Start the app's stores from what's on the "phone", like opening the app. */
export async function launch() {
  jest.resetModules();
  const app = {
    ...(require('@/store/auth') as typeof import('@/store/auth')),
    ...(require('@/store/data') as typeof import('@/store/data')),
    ...(require('@/store/actions') as typeof import('@/store/actions')),
    ...(require('@/store/settings') as typeof import('@/store/settings')),
    ...(require('@/store/focus') as typeof import('@/store/focus')),
    ...(require('@/store/storage') as typeof import('@/store/storage')),
    ...(require('@/store/sync') as typeof import('@/store/sync')),
  };
  // Loading the app installs Expo's own fetch, so the fake server goes in after that.
  server.install();
  running = app;
  app.startAuth();
  await until(() => app.useAuth.getState().ready && (app.useData.getState().hydrated || !!app.useLoadFailures.getState()['gz-data']));
  if (app.useData.getState().hydrated) app.startSync();
  return app;
}

export type App = Awaited<ReturnType<typeof launch>>;

/** A fresh phone and server; signed in unless told otherwise. */
export function setUp({ signedIn = true } = {}) {
  globalThis.disk.clear();
  globalThis.failReads.clear();
  globalThis.alerts.clear();
  server = new FakeServer();
  const session = login();
  if (signedIn) globalThis.disk.set(AUTH_KEY, JSON.stringify(session));
  return { server, userId: session.user.id };
}

export const titles = (rows: Record<string, unknown>[]) => rows.filter((r) => !r.deleted).map((r) => r.title).sort();
export const local = (app: App, table: 'tasks' | 'habits' | 'goals' | 'notes') => titles(Object.values(app.useData.getState()[table]) as unknown as Record<string, unknown>[]);

/** Put a saved copy of the data store on the phone, as an older version of the app left it. */
export function saveData(state: Record<string, unknown>, version = 4) {
  const empty = { goals: {}, tasks: {}, blocks: {}, notes: {}, habits: {}, days: {}, dirty: {}, cursors: {}, ownerId: null };
  globalThis.disk.set('gz-data', JSON.stringify({ state: { ...empty, ...state }, version }));
}
