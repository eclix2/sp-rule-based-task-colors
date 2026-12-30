import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPriority, DEFAULT_SETTINGS, priorityOf } from '../src/priority.js';

function fixture(shared = new Map()) {
  const tasks = [{ id: 'old', priority: 3 }, { id: 'child', priority: 1, parentId: 'old' }, { id: 'done', priority: 2, isDone: true }];
  let writes = 0;
  let fail;
  let onWrite;
  const api = {
    getTasks: async () => structuredClone(tasks),
    loadSyncedData: async key => shared.get(key) ?? null,
    persistDataSynced: async (raw, key) => { if (fail === key) throw new Error('disk'); shared.set(key, raw); writes++; if (onWrite) onWrite(key); },
    showSnack() {}, translate: key => key,
  };
  const controller = { setColor: async (id, color, meta) => api.persistDataSynced(JSON.stringify({ v: 1, color, ...meta }), `task/${id}`) };
  return { tasks, shared, api, priority: createPriority(api, controller), get writes() { return writes; }, set fail(key) { fail = key; }, set onWrite(fn) { onWrite = fn; } };
}
const color = (f, id) => JSON.parse(f.shared.get(`task/${id}`) || 'null');
const enable = f => f.priority.saveSettings({ ...DEFAULT_SETTINGS, enabled: true });

test('priority validates numbers, missing and null; never accepts strings or arbitrary values', () => {
  for (const priority of [1, 2, 3]) assert.equal(priorityOf({ priority }), priority);
  assert.equal(priorityOf({}), null);
  assert.equal(priorityOf({ priority: null }), null);
  for (const priority of ['1', 0, 4]) assert.equal(priorityOf({ priority }), undefined);
});

test('enabling preserves old manual colors; creation/change enroll, subtask is independent; clearing resets only auto', async () => {
  const f = fixture();
  f.shared.set('task/old', '{"v":1,"color":"#123456"}');
  await f.priority.refresh(); await enable(f);
  assert.equal(color(f, 'old').color, '#123456');
  assert.equal(color(f, 'child'), null);
  f.tasks.push({ id: 'new', priority: 2 });
  f.tasks[1].priority = 3;
  await f.priority.refresh();
  assert.equal(color(f, 'new').color, '#fbbc04');
  assert.equal(color(f, 'child').color, '#ea4335');
  assert.equal(color(f, 'old').color, '#123456');
  f.tasks[1].priority = null; f.tasks[0].priority = null;
  await f.priority.refresh();
  assert.equal(color(f, 'child').color, null);
  assert.equal(color(f, 'old').color, '#123456');
});

test('manual input is kept until the priority changes; disabling freezes assignments; restart and palette updates reconcile managed only', async () => {
  const f = fixture(); await f.priority.refresh(); await enable(f);
  await f.priority.manual('old', '#000000'); await f.priority.refresh();
  assert.equal(color(f, 'old').color, '#000000');
  f.tasks[0].priority = 2; await f.priority.refresh();
  assert.equal(color(f, 'old').color, '#fbbc04');
  f.tasks[0].priority = 3; await f.priority.refresh();
  await f.priority.saveSettings(DEFAULT_SETTINGS);
  f.tasks[0].priority = 1; await f.priority.refresh();
  assert.equal(color(f, 'old').color, '#ea4335');
  await enable(f); assert.equal(color(f, 'old').color, '#34a853');
  const next = fixture(f.shared); next.tasks[0].priority = 2;
  await next.priority.refresh();
  assert.equal(color(next, 'old').color, '#fbbc04');
  await next.priority.saveSettings({ enabled: true, palette: { ...DEFAULT_SETTINGS.palette, 2: '#abcdef' } });
  assert.equal(color(next, 'old').color, '#abcdef');
  const count = next.writes;
  await next.priority.refresh(); await next.priority.refresh();
  assert.equal(next.writes, count);
});

test('bulk is independent of enable, excludes done, previews replacements and repeat is empty; undo skips later same-color writes', async () => {
  const f = fixture(); f.shared.set('task/old', '{"v":1,"color":"#123456"}');
  const preview = await f.priority.plan(false);
  assert.equal(preview.changes.length, 2);
  assert.equal(preview.changes.filter(c => c.manual).length, 1);
  assert.equal(f.writes, 0);
  assert.equal((await f.priority.bulk(preview)).applied, 2);
  assert.equal(color(f, 'done'), null);
  assert.equal((await f.priority.plan()).changes.length, 0);
  await f.priority.bulk(await f.priority.plan());
  await f.priority.manual('old', '#ea4335');
  const report = await f.priority.undo();
  assert.equal(report.applied, 1); assert.equal(report.skipped, 1);
  assert.equal(color(f, 'old').color, '#ea4335');
  assert.equal(color(f, 'child').color, null);
});

test('bulk skips stale priority/color, includes done explicitly, reports errors, and cancellation leaves remaining queue untouched', async () => {
  const f = fixture(); let preview = await f.priority.plan(true);
  f.tasks[0].priority = 2;
  f.shared.set('task/child', '{"v":1,"color":"#111111"}');
  f.fail = 'task/done';
  assert.deepEqual(await f.priority.bulk(preview), { applied: 0, skipped: 2, errors: 1, cancelled: false });
  f.fail = undefined;
  preview = await f.priority.plan(true);
  f.onWrite = key => { if (key.startsWith('task/')) f.priority.cancel(); };
  const result = await f.priority.bulk(preview);
  assert.equal(result.applied, 1); assert.equal(result.cancelled, true);
  assert.equal(color(f, 'done'), null);
});

test('backup failure prevents mutations; unknown priorities never acquire an automatic color', async () => {
  const f = fixture(); await f.priority.refresh(); await enable(f);
  f.tasks.push({ id: 'invalid', priority: 99 }); await f.priority.refresh();
  assert.equal(color(f, 'invalid'), null);
  const preview = await f.priority.plan(); f.fail = 'priority/undo';
  await assert.rejects(f.priority.bulk(preview));
  assert.equal(color(f, 'old'), null);
  assert.equal(f.priority.busy, false);
});

test('failed automatic transition retries, and a change during backup is not overwritten', async () => {
  const f = fixture(); await f.priority.refresh(); await enable(f);
  f.tasks[0].priority = 2; f.tasks[1].priority = 2; f.fail = 'task/old';
  await assert.rejects(f.priority.refresh());
  f.fail = undefined; await f.priority.refresh();
  assert.equal(color(f, 'old').color, '#fbbc04');
  assert.equal(color(f, 'child').color, '#fbbc04');
  // Reset this fixture to an unmanaged child before testing stale backup.
  f.shared.delete('task/child');
  const preview = await f.priority.plan(true);
  f.onWrite = key => { if (key === 'priority/undo') f.tasks[1].priority = 3; };
  const report = await f.priority.bulk(preview);
  assert.equal(report.skipped, 1);
  assert.equal(color(f, 'child'), null);
});
