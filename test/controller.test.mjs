import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createController } from '../src/controller.js';

const encodeColor = (color) => JSON.stringify({ v: 1, color });

function setup() {
  const data = new Map();
  const callbacks = new Map();
  let timerId = 0;
  let reads = 0;
  let tasks = [{ id: 'parent' }, { id: 'child' }];
  const api = {
    getTasks: async () => tasks,
    loadSyncedData: async (key) => {
      reads++;
      return data.get(key) ?? null;
    },
    persistDataSynced: async (value, key) => {
      data.set(key, value);
    },
    translate: (key) => key,
    showSnack: () => {},
  };
  const timers = {
    setTimeout: (fn) => {
      callbacks.set(++timerId, fn);
      return timerId;
    },
    clearTimeout: (id) => callbacks.delete(id),
  };
  const frames = [];
  const controller = createController(
    api,
    (colors) => frames.push(new Map(colors)),
    timers,
  );
  return {
    api,
    controller,
    data,
    frames,
    callbacks,
    get reads() {
      return reads;
    },
    setTasks: (value) => {
      tasks = value;
    },
  };
}

test('tasks have separate keys, reset is a synced tombstone, reload restores the remaining task', async () => {
  const s = setup();
  await s.controller.refresh();
  await s.controller.setColor('parent', '#abc');
  await s.controller.setColor('child', '#123456');
  assert.equal(s.data.get('task/parent'), encodeColor('#aabbcc'));
  assert.equal(s.data.get('task/child'), encodeColor('#123456'));
  await s.controller.setColor('parent', null);
  assert.equal(s.data.get('task/parent'), encodeColor(null));
  const other = createController(s.api, () => {});
  await other.refresh();
  assert.equal(other.colors.has('parent'), false);
  assert.equal(other.colors.get('child'), '#123456');
  other.stop();
  s.controller.stop();
});

test('ordinary task updates do not reread all known keys', async () => {
  const s = setup();
  await s.controller.refresh();
  const reads = s.reads;
  await s.controller.refresh(false);
  assert.equal(s.reads, reads);
  s.setTasks([{ id: 'parent' }, { id: 'child' }, { id: 'new' }]);
  await s.controller.refresh(false);
  assert.equal(s.reads, reads + 1);
  s.controller.stop();
});

test('a stale load cannot replace a local edit that started while the load was pending', async () => {
  const s = setup();
  await s.controller.refresh();
  let resolve;
  s.api.loadSyncedData = (key) =>
    key === 'task/parent'
      ? new Promise((done) => {
          resolve = done;
        })
      : Promise.resolve(null);
  const reading = s.controller.refresh();
  await new Promise((done) => setImmediate(done));
  await s.controller.setColor('parent', '#112233');
  resolve(encodeColor('#ffffff'));
  await reading;
  assert.equal(s.controller.colors.get('parent'), '#112233');
  s.controller.stop();
});

test('failed writes restore the previous color and reject invalid or deleted tasks', async () => {
  const s = setup();
  s.data.set('task/parent', encodeColor('#112233'));
  await s.controller.refresh();
  s.api.persistDataSynced = async () => {
    throw new Error('offline storage failure');
  };
  await assert.rejects(s.controller.setColor('parent', '#ffffff'));
  assert.equal(s.controller.colors.get('parent'), '#112233');
  await assert.rejects(s.controller.setColor('parent', 'malformed'));
  await assert.rejects(s.controller.setColor('deleted', '#ffffff'));
  s.controller.stop();
});

test('unload cancels callbacks and a late read cannot render after unloading', async () => {
  const s = setup();
  await s.controller.refresh();
  await s.controller.setColor('parent', '#abcdef');
  s.controller.schedule();
  assert.ok(s.callbacks.size);
  let resolve;
  s.api.getTasks = () =>
    new Promise((done) => {
      resolve = done;
    });
  const reading = s.controller.refresh();
  const count = s.frames.length;
  s.controller.stop();
  resolve([{ id: 'parent' }]);
  await reading;
  assert.equal(s.callbacks.size, 0);
  assert.equal(s.frames.length, count);
});
