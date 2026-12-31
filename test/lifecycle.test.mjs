import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

test('reinitializing the host plugin leaves one stylesheet and a stale unload cannot remove the new instance', () => {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))],
    bundle: true,
    format: 'iife',
    write: false,
  }).outputFiles[0].text;
  const styles = new Set();
  const unload = [];
  const ready = [];
  const context = vm.createContext({
    PluginAPI: {
      translate: (key) => key,
      Hooks: {},
      onUnload: (fn) => unload.push(fn),
      onReady: (fn) => ready.push(fn),
      registerHook: () => {},
      registerTaskContextMenuEntry: () => {},
      registerConfigHandler: () => {},
    },
    document: {
      createElement: () => {
        const el = { remove: () => styles.delete(el) };
        return el;
      },
      head: { append: (el) => styles.add(el) },
    },
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(code, context);
  vm.runInContext(code, context);
  assert.equal(styles.size, 1);
  unload[0]();
  assert.equal(styles.size, 1);
  unload[1]();
  assert.equal(styles.size, 0);
});

test('the app events that can change a match trigger a rule check, and others do not', async (t) => {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))], bundle: true, format: 'iife', write: false,
  }).outputFiles[0].text;
  const hooks = {};
  // Both the saved colors and the shown ones read the rules.
  let checks = 0;
  const context = vm.createContext({
    PluginAPI: {
      translate: (key) => key,
      Hooks: { ACTION: 'action', ANY_TASK_UPDATE: 'any', PERSISTED_DATA_CHANGED: 'data', LANGUAGE_CHANGE: 'l', WORK_CONTEXT_CHANGE: 'w', DATA_CHANGED: 'changed' },
      onUnload: () => {}, onReady: () => {}, registerTaskContextMenuEntry: () => {}, registerConfigHandler: () => {},
      registerHook: (name, fn) => { hooks[name] = fn; },
      getTasks: async () => [],
      loadSyncedData: async (key) => { if (key === 'rules/settings') checks++; return null; },
    },
    document: { createElement: () => ({ remove() {} }), head: { append() {} } },
    CSS: { escape: (value) => value },
    setTimeout, clearTimeout,
  });
  vm.runInContext(code, context);
  t.after(() => vm.runInContext("globalThis[Symbol.for('rule-based-task-colors.lifecycle')]()", context));
  const count = async (fire) => {
    checks = 0;
    fire();
    await new Promise((resolve) => setTimeout(resolve, 120));
    return checks;
  };
  assert.equal(await count(() => hooks.any({})), 2);
  assert.equal(await count(() => hooks.data()), 2);
  for (const type of ['[Task] Add SubTask', '[Tag] Delete Tag', '[Tag] Delete multiple Tags', '[Task Shared] moveToOtherProject', '[Task Shared] applyShortSyntax']) {
    assert.equal(await count(() => hooks.action({ action: { type } })), 2, type);
  }
  // This only refreshes what is shown.
  assert.equal(await count(() => hooks.action({ action: { type: '[Planner] Plan Task for Day' } })), 1);
  assert.equal(await count(() => hooks.action({ action: { type: '[TimeTracking] Add time spent' } })), 0);
  // The host can load the plugin twice; the first copy must then stay idle.
  const first = { ...hooks };
  vm.runInContext(code, context);
  assert.equal(await count(() => { first.any({}); first.data(); }), 0);
  assert.equal(await count(() => hooks.any({})), 2);
});

test('due colors wait for the saved colors, follow the clock and synced changes, and stop on unload', async (t) => {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))], bundle: true, format: 'iife', write: false,
  }).outputFiles[0].text;
  const hooks = {};
  const style = { remove() {} };
  const painted = [];
  Object.defineProperty(style, 'textContent', { get: () => painted.at(-1) ?? '', set: (css) => painted.push(css) });
  const day = { todayStr: '2026-12-30', startOfNextDayDiffMs: 0 };
  const tasks = [
    { id: 'hand', title: 'x', dueDay: '2026-12-01' },
    { id: 'later', title: 'x', dueDay: '2026-12-30' },
  ];
  const data = {
    'rules/settings': JSON.stringify({ v: 2, since: 1, saturation: 100, rules: [{ type: 'due', value: 'overdue', color: '#ff0000' }] }),
    'task/hand': JSON.stringify({ v: 1, color: '#00ff00', auto: false, hand: true }),
  };
  const writes = [];
  let ready;
  const context = vm.createContext({
    PluginAPI: {
      translate: (key) => key,
      Hooks: { ACTION: 'action', DATA_CHANGED: 'changed', DAY_CHANGE: 'day' },
      onUnload: () => {}, onReady: (fn) => { ready = fn; }, registerTaskContextMenuEntry: () => {}, registerConfigHandler: () => {},
      registerHook: (name, fn) => { hooks[name] = fn; },
      getTasks: async () => structuredClone(tasks),
      getDayContext: async () => ({ ...day }),
      // Saved colors arrive last, as with a long task list.
      loadSyncedData: async (key) => {
        if (key.startsWith('task/')) await new Promise((resolve) => setTimeout(resolve, 20));
        return data[key] ?? null;
      },
      persistDataSynced: async (raw, key) => writes.push(key),
    },
    document: { createElement: () => style, head: { append() {} } },
    CSS: { escape: (value) => value },
    // A hundred times faster than the real clock.
    setTimeout: (fn, ms) => setTimeout(fn, ms / 100), clearTimeout,
  });
  vm.runInContext(code, context);
  const unload = () => vm.runInContext("globalThis[Symbol.for('rule-based-task-colors.lifecycle')]?.()", context);
  t.after(unload);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shows = (id, color) => (painted.at(-1) || '').split('\n').some((line) => line.includes(`"${id}"`) && line.includes(color));
  await ready();
  assert.equal(painted.some((css) => css.includes('#ff0000')), false);
  assert.ok(shows('hand', '#00ff00'));
  assert.equal(shows('later', '#ff0000'), false);
  day.todayStr = '2026-12-31';
  await wait(700);
  assert.ok(shows('later', '#ff0000'));
  tasks.push({ id: 'synced', title: 'x', dueDay: '2026-12-01' });
  hooks.changed();
  await wait(130);
  assert.ok(shows('synced', '#ff0000'));
  assert.deepEqual(writes, []);
  unload();
  const count = painted.length;
  tasks.pop();
  await wait(700);
  assert.equal(painted.length, count);
});

test('the sidebar link appears only when switched on, once, and opens the running instance', async (t) => {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))], bundle: true, format: 'iife', write: false,
  }).outputFiles[0].text;
  const hooks = {};
  const links = [];
  let dialogs = 0;
  let settings = { v: 2, rules: [] };
  const context = vm.createContext({
    PluginAPI: {
      translate: (key) => key,
      Hooks: { PERSISTED_DATA_CHANGED: 'data' },
      onUnload: () => {}, onReady: (fn) => fn(), registerTaskContextMenuEntry: () => {}, registerConfigHandler: () => {},
      registerMenuEntry: (cfg) => links.push(cfg),
      registerHook: (name, fn) => { hooks[name] = fn; },
      getTasks: async () => [], getAllTags: async () => [], getAllProjects: async () => [], getAppState: async () => ({}),
      loadSyncedData: async (key) => (key === 'rules/settings' ? JSON.stringify(settings) : null),
      openDialog: async () => { dialogs++; }, showSnack: () => {},
    },
    document: { createElement: () => ({ remove() {} }), head: { append() {} }, getElementById: () => null },
    CSS: { escape: (value) => value }, crypto,
    setTimeout, clearTimeout,
  });
  t.after(() => vm.runInContext("globalThis[Symbol.for('rule-based-task-colors.lifecycle')]()", context));
  const wait = () => new Promise((resolve) => setTimeout(resolve, 200));
  vm.runInContext(code, context);
  await wait();
  assert.equal(links.length, 0);
  settings = { ...settings, sidebar: true };
  hooks.data();
  await wait();
  hooks.data();
  await wait();
  assert.equal(links.length, 1);
  // The app may start the plugin twice and then keeps the first link.
  vm.runInContext(code, context);
  links[0].onClick();
  await wait();
  assert.equal(dialogs, 1);
});

test('other plugins can look up the swatch a task shows, until this instance unloads', async () => {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))], bundle: true, format: 'iife', write: false,
  }).outputFiles[0].text;
  const data = {
    'rules/settings': { v: 2, inherit: true, strength: 50, saturation: 10, rules: [{ type: 'due', value: 'overdue', color: '#ff7a00' }] },
    'task/hand': { v: 1, color: '#000000', hand: true },
    'task/custom': { v: 1, color: '#123456', hand: true },
  };
  const task = (id, more) => ({ id, title: id, tagIds: [], created: 1, ...more });
  const unload = [];
  const context = vm.createContext({
    PluginAPI: {
      translate: (key) => key, Hooks: {},
      onUnload: (fn) => unload.push(fn), onReady: (fn) => fn(), registerTaskContextMenuEntry: () => {}, registerConfigHandler: () => {}, registerHook: () => {},
      getTasks: async () => [task('hand'), task('custom'), task('none'), task('late', { dueDay: '2000-01-01' }), task('child', { parentId: 'late' })],
      getAppState: async () => ({}), showSnack: () => {}, persistDataSynced: async () => {},
      loadSyncedData: async (key) => (data[key] ? JSON.stringify(data[key]) : null),
    },
    document: { createElement: () => ({ remove() {} }), head: { append() {} } },
    CSS: { escape: (value) => value }, crypto,
    setTimeout, clearTimeout,
  });
  const lookup = () => vm.runInContext("globalThis[Symbol.for('rule-based-task-colors.lookup')]", context);
  vm.runInContext(code, context);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(['hand', 'late', 'child', 'custom', 'none', 'unknown'].map(lookup()), ['black', 'orange', 'orange', null, null, null]);
  vm.runInContext(code, context);
  const second = lookup();
  unload[0]();
  assert.equal(lookup(), second);
  unload[1]();
  assert.equal(lookup(), undefined);
});
