import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutomation } from '../src/automation.js';

const RULES = [['3', '#ea4335'], ['2', '#fbbc04'], ['1', '#34a853']].map(([value, color]) => ({ type: 'priority', value, color }));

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
  return { tasks, shared, api, automation: createAutomation(api, controller), get writes() { return writes; }, set fail(key) { fail = key; }, set onWrite(fn) { onWrite = fn; } };
}
const color = (f, id) => JSON.parse(f.shared.get(`task/${id}`) || 'null');
const enable = f => f.automation.saveRules(RULES);

test('enabling preserves old manual colors; creation/change enroll, subtask is independent; clearing resets only auto', async () => {
  const f = fixture();
  f.shared.set('task/old', '{"v":1,"color":"#123456"}');
  await f.automation.refresh(); await enable(f);
  assert.equal(color(f, 'old').color, '#123456');
  assert.equal(color(f, 'child'), null);
  f.tasks.push({ id: 'new', priority: 2, created: Date.now() });
  f.tasks[1].priority = 3;
  await f.automation.refresh();
  assert.equal(color(f, 'new').color, '#fbbc04');
  assert.equal(color(f, 'child').color, '#ea4335');
  assert.equal(color(f, 'old').color, '#123456');
  f.tasks[1].priority = null; f.tasks[0].priority = null;
  await f.automation.refresh();
  assert.equal(color(f, 'child').color, null);
  assert.equal(color(f, 'old').color, '#123456');
});

test('manual input is kept until the priority changes; restart and color updates reconcile', async () => {
  const f = fixture(); await f.automation.refresh(); await enable(f);
  await f.automation.manual('old', '#000000'); await f.automation.refresh();
  assert.equal(color(f, 'old').color, '#000000');
  f.tasks[0].priority = 2; await f.automation.refresh();
  assert.equal(color(f, 'old').color, '#fbbc04');
  const next = fixture(f.shared); next.tasks[0].priority = 1;
  await next.automation.refresh();
  assert.equal(color(next, 'old').color, '#34a853');
  await next.automation.saveRules([{ ...RULES[2], color: '#abcdef' }]);
  assert.equal(color(next, 'old').color, '#abcdef');
  const count = next.writes;
  await next.automation.refresh(); await next.automation.refresh();
  assert.equal(next.writes, count);
});

test('bulk excludes done, previews replacements and repeat is empty; undo skips later same-color writes', async () => {
  const f = fixture(); f.shared.set('task/old', '{"v":1,"color":"#123456"}');
  await enable(f);
  const count = f.writes;
  const preview = await f.automation.plan(false);
  assert.equal(preview.changes.length, 2);
  assert.equal(preview.changes.filter(c => c.manual).length, 1);
  assert.equal(f.writes, count);
  assert.equal((await f.automation.bulk(preview)).applied, 2);
  assert.equal(color(f, 'done'), null);
  assert.equal((await f.automation.plan()).changes.length, 0);
  await f.automation.bulk(await f.automation.plan());
  await f.automation.manual('old', '#ea4335');
  const report = await f.automation.undo();
  assert.equal(report.applied, 1); assert.equal(report.skipped, 1);
  assert.equal(color(f, 'old').color, '#ea4335');
  assert.equal(color(f, 'child').color, null);
});

test('bulk skips stale priority/color, includes done explicitly, reports errors, and cancellation leaves remaining queue untouched', async () => {
  const f = fixture(); await enable(f); let preview = await f.automation.plan(true);
  f.tasks[0].priority = 2;
  f.shared.set('task/child', '{"v":1,"color":"#111111"}');
  f.fail = 'task/done';
  assert.deepEqual(await f.automation.bulk(preview), { applied: 0, skipped: 2, errors: 1, cancelled: false });
  f.fail = undefined;
  preview = await f.automation.plan(true);
  f.onWrite = key => { if (key.startsWith('task/')) f.automation.cancel(); };
  const result = await f.automation.bulk(preview);
  assert.equal(result.applied, 1); assert.equal(result.cancelled, true);
  assert.equal(color(f, 'done'), null);
});

test('backup failure prevents mutations; unknown priorities never acquire an automatic color', async () => {
  const f = fixture(); await f.automation.refresh(); await enable(f);
  f.tasks.push({ id: 'invalid', priority: 99, created: Date.now() }); await f.automation.refresh();
  assert.equal(color(f, 'invalid'), null);
  const preview = await f.automation.plan(); f.fail = 'priority/undo';
  await assert.rejects(f.automation.bulk(preview));
  assert.equal(color(f, 'old'), null);
  assert.equal(f.automation.busy, false);
});

test('failed automatic transition retries, and a change during backup is not overwritten', async () => {
  const f = fixture(); await f.automation.refresh(); await enable(f);
  f.tasks[0].priority = 2; f.tasks[1].priority = 2; f.fail = 'task/old';
  await assert.rejects(f.automation.refresh());
  f.fail = undefined; await f.automation.refresh();
  assert.equal(color(f, 'old').color, '#fbbc04');
  assert.equal(color(f, 'child').color, '#fbbc04');
  // Reset this fixture to an unmanaged child before testing stale backup.
  f.shared.delete('task/child');
  const preview = await f.automation.plan(true);
  f.onWrite = key => { if (key === 'priority/undo') f.tasks[1].priority = 3; };
  const report = await f.automation.bulk(preview);
  assert.equal(report.skipped, 1);
  assert.equal(color(f, 'child'), null);
});

test('a bulk run over thousands of tasks stays within the 256 KB entry limit and can be undone', async () => {
  const f = fixture();
  f.tasks.length = 0;
  const count = 1000;
  for (let i = 0; i < count; i++) {
    f.tasks.push({ id: `task-with-a-long-id-${i}`, priority: 3 });
    f.shared.set(`task/task-with-a-long-id-${i}`, JSON.stringify({ v: 1, color: '#123456', auto: false, revision: crypto.randomUUID(), sig: '0123456789abcd', hand: true }));
  }
  const persist = f.api.persistDataSynced;
  f.api.persistDataSynced = async (raw, key) => { if (raw.length > 256 * 1024) throw new Error('too large'); return persist(raw, key); };
  await enable(f);
  assert.deepEqual(await f.automation.bulk(await f.automation.plan()), { applied: count, skipped: 0, errors: 0, cancelled: false });
  assert.equal(JSON.parse(f.shared.get('priority/undo')).parts, 3);
  assert.deepEqual(await f.automation.undo(), { applied: count, skipped: 0, errors: 0 });
  assert.equal(color(f, 'task-with-a-long-id-999').color, '#123456');
  // A shorter run must not bring back parts of the longer one.
  f.tasks.length = 2;
  await f.automation.bulk(await f.automation.plan());
  assert.equal((await f.automation.undo()).applied, 2);
});
