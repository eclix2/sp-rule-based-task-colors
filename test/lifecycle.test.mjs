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

test('the app events that can change a match trigger a rule check, and others do not', async () => {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))], bundle: true, format: 'iife', write: false,
  }).outputFiles[0].text;
  const hooks = {};
  let checks = 0;
  const context = vm.createContext({
    PluginAPI: {
      translate: (key) => key,
      Hooks: { ACTION: 'action', ANY_TASK_UPDATE: 'any', PERSISTED_DATA_CHANGED: 'data', LANGUAGE_CHANGE: 'l', WORK_CONTEXT_CHANGE: 'w' },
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
  const count = async (fire) => {
    checks = 0;
    fire();
    await new Promise((resolve) => setTimeout(resolve, 120));
    return checks;
  };
  assert.equal(await count(() => hooks.any({})), 1);
  assert.equal(await count(() => hooks.data()), 1);
  for (const type of ['[Task] Add SubTask', '[Tag] Delete Tag', '[Tag] Delete multiple Tags', '[Task Shared] moveToOtherProject', '[Task Shared] applyShortSyntax']) {
    assert.equal(await count(() => hooks.action({ action: { type } })), 1, type);
  }
  assert.equal(await count(() => hooks.action({ action: { type: '[TimeTracking] Add time spent' } })), 0);
  vm.runInContext("globalThis[Symbol.for('sp-task-color-plugin.lifecycle')]()", context);
});
