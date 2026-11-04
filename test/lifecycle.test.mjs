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
