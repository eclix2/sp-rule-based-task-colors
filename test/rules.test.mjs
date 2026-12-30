import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPriority, DEFAULT_SETTINGS } from '../src/priority.js';
import { cleanRules, ruleColor, signature } from '../src/rules.js';

const RED = '#ff0000';
const BLUE = '#0000ff';
const GREEN = '#00ff00';
const contains = (value, color = BLUE) => ({ type: 'contains', value, color });

function fixture({ shared = new Map(), tasks = [] } = {}) {
  const f = { shared, tasks, fail: undefined };
  const api = {
    getTasks: async () => structuredClone(tasks),
    loadSyncedData: async (key) => shared.get(key) ?? null,
    persistDataSynced: async (raw, key) => {
      if (f.fail === key) throw new Error('disk');
      shared.set(key, raw);
    },
    showSnack() {}, translate: (key) => key,
  };
  const controller = { setColor: (id, color, meta) => api.persistDataSynced(JSON.stringify({ v: 1, color, ...meta }), `task/${id}`) };
  f.priority = createPriority(api, controller);
  f.save = (rules, settings = DEFAULT_SETTINGS) => f.priority.saveSettings(settings, rules);
  f.color = (id) => JSON.parse(shared.get(`task/${id}`) || 'null')?.color ?? null;
  f.add = async (task) => { tasks.push({ title: '', tagIds: [], projectId: 'p', created: Date.now(), ...task }); await f.priority.refresh(); };
  f.edit = async (id, change) => { Object.assign(tasks.find((t) => t.id === id), change); await f.priority.refresh(); };
  return f;
}
const withPriority = { ...DEFAULT_SETTINGS, enabled: true };

test('title rules: contains, starts with, capital letters, order and no match', () => {
  const starts = { type: 'starts', value: 'call', color: RED };
  assert.equal(ruleColor([contains('invoice')], { title: 'Send INVOICE now' }), BLUE);
  assert.equal(ruleColor([contains('INVOICE')], { title: 'send invoice' }), BLUE);
  assert.equal(ruleColor([starts], { title: 'Call Sam' }), RED);
  assert.equal(ruleColor([starts], { title: 'Recall Sam' }), null);
  assert.equal(ruleColor([starts, contains('sam')], { title: 'Call Sam' }), RED);
  assert.equal(ruleColor([contains('sam'), starts], { title: 'Call Sam' }), BLUE);
  assert.equal(ruleColor([contains('invoice')], { title: 'Lunch' }), null);
  assert.equal(ruleColor([contains('x')], {}), null);
});

test('tag and project rules match by ID', () => {
  const rules = [{ type: 'tag', value: 't1', color: RED }, { type: 'project', value: 'p1', color: GREEN }];
  assert.equal(ruleColor(rules, { title: 't1', tagIds: ['t1'], projectId: 'p1' }), RED);
  assert.equal(ruleColor(rules, { title: '', tagIds: [], projectId: 'p1' }), GREEN);
  assert.equal(ruleColor(rules, { title: 'p1', projectId: 'p2' }), null);
});

test('empty and malformed rules are dropped', () => {
  assert.deepEqual(cleanRules([contains('  '), contains(' a '), { type: 'tag', value: '', color: RED }, { type: 'nope', value: 'a', color: RED }, contains('a', 'red'), null]), [contains('a')]);
  assert.deepEqual(cleanRules('broken'), []);
});

test('signature follows title, tags, project and priority only, and never contains the title', () => {
  const task = { title: 'Secret', tagIds: ['a', 'b'], projectId: 'p', priority: null };
  assert.equal(signature(task), signature({ ...task, tagIds: ['b', 'a', 'TODAY'], priority: undefined, isDone: true, timeSpent: 5 }));
  for (const change of [{ title: 'Other' }, { tagIds: ['a'] }, { projectId: 'q' }, { priority: 1 }]) {
    assert.notEqual(signature(task), signature({ ...task, ...change }));
  }
  assert.ok(!signature(task).includes('Secret'));
});

test('new tasks are colored, existing ones are not, and no match stays uncolored', async () => {
  const f = fixture({ tasks: [{ id: 'old', title: 'Invoice 1', tagIds: [], created: 1 }] });
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'new', title: 'Invoice 2' });
  await f.add({ id: 'other', title: 'Lunch' });
  assert.equal(f.color('new'), BLUE);
  assert.equal(f.color('old'), null);
  assert.equal(f.shared.has('task/other'), false);
});

test('a task created empty and named afterwards is colored; renaming away clears the rule color', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice'), { type: 'tag', value: 't1', color: RED }, { type: 'project', value: 'work', color: GREEN }]);
  await f.add({ id: 'a' });
  assert.equal(f.color('a'), null);
  await f.edit('a', { title: 'Invoice' });
  assert.equal(f.color('a'), BLUE);
  await f.edit('a', { title: 'Lunch' });
  assert.equal(f.color('a'), null);
  await f.edit('a', { projectId: 'work' });
  assert.equal(f.color('a'), GREEN);
  await f.edit('a', { tagIds: ['t1'] });
  assert.equal(f.color('a'), RED);
});

test('rules win over priority colors, which return when no rule matches', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice')], withPriority);
  await f.add({ id: 'a', title: 'Invoice', priority: 3 });
  assert.equal(f.color('a'), BLUE);
  await f.edit('a', { title: 'Lunch' });
  assert.equal(f.color('a'), DEFAULT_SETTINGS.palette[3]);
  await f.edit('a', { priority: null });
  assert.equal(f.color('a'), null);
});

test('a hand-set color survives refresh, saving rules and restart, until the task changes and a rule matches', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  await f.priority.manual('a', GREEN);
  await f.priority.refresh();
  assert.equal(f.color('a'), GREEN);
  const restarted = fixture({ shared: f.shared, tasks: f.tasks });
  await restarted.priority.refresh();
  assert.equal(restarted.color('a'), GREEN);
  // No rule matches the new title: keep it, also when a matching rule is saved later.
  await restarted.edit('a', { title: 'Lunch' });
  await restarted.save([contains('invoice'), contains('lunch', RED)]);
  assert.equal(restarted.color('a'), GREEN);
  await restarted.edit('a', { title: 'Late lunch' });
  assert.equal(restarted.color('a'), RED);
});

test('coloring by hand right after a rename is not overwritten', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Lunch' });
  f.tasks[0].title = 'Invoice';
  await f.priority.manual('a', GREEN);
  await f.priority.refresh();
  assert.equal(f.color('a'), GREEN);
});

test('resetting a color by hand also holds until the task changes', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  await f.priority.manual('a', null);
  await f.priority.refresh();
  assert.equal(f.color('a'), null);
});

test('rules are saved and reloaded; saving without rules keeps them', async () => {
  const f = fixture();
  await f.save([contains(' invoice '), contains('')]);
  await f.priority.saveSettings(DEFAULT_SETTINGS);
  const next = fixture({ shared: f.shared });
  assert.deepEqual((await next.priority.loadRules()).rules, [contains('invoice')]);
  f.shared.set('rules/settings', 'broken');
  assert.deepEqual((await next.priority.loadRules()).rules, []);
});

test('tasks added and renamed while the plugin was not running are picked up at startup', async () => {
  const f = fixture({ tasks: [{ id: 'old', title: 'Invoice', tagIds: [], created: 1 }] });
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'named', title: 'Lunch' });
  await f.priority.manual('named', GREEN);
  f.tasks.push({ id: 'offline', title: 'Invoice', tagIds: [], created: Date.now() + 1000 });
  f.tasks[1].title = 'Invoice';
  const next = fixture({ shared: f.shared, tasks: f.tasks });
  await next.priority.refresh();
  assert.equal(next.color('offline'), BLUE);
  assert.equal(next.color('named'), BLUE);
  assert.equal(next.color('old'), null);
});

test('changing a rule color updates its tasks; deleting the rule clears them', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  await f.save([contains('invoice', RED)]);
  assert.equal(f.color('a'), RED);
  await f.save([]);
  assert.equal(f.color('a'), null);
});

test('a failed write is retried by the next event', async () => {
  const f = fixture();
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  f.fail = 'task/a';
  await assert.rejects(f.add({ id: 'a', title: 'Invoice' }));
  f.fail = undefined;
  await f.priority.refresh();
  assert.equal(f.color('a'), BLUE);
});

test('bulk rules color only matching unfinished tasks and can be undone; bulk priority leaves rule matches alone', async () => {
  const f = fixture({ tasks: [
    { id: 'a', title: 'Invoice', tagIds: [], created: 1, priority: 3 },
    { id: 'b', title: 'Lunch', tagIds: [], created: 1, priority: 3 },
    { id: 'c', title: 'Invoice', tagIds: [], created: 1, isDone: true },
    { id: 'd', title: 'Invoice', tagIds: [], created: 1 },
  ] });
  f.shared.set('task/d', `{"v":1,"color":"${GREEN}"}`);
  await f.priority.refresh();
  await f.save([contains('invoice')]);
  const plan = await f.priority.plan(false, 'rules');
  assert.deepEqual(plan.changes.map((c) => [c.id, c.manual]), [['a', false], ['d', true]]);
  assert.equal((await f.priority.bulk(plan)).applied, 2);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(f.color), [BLUE, null, null, BLUE]);
  assert.equal((await f.priority.plan(false, 'rules')).changes.length, 0);
  assert.deepEqual((await f.priority.plan(false, 'priority')).changes.map((c) => c.id), ['b']);
  assert.equal((await f.priority.undo()).applied, 2);
  await f.priority.refresh();
  assert.deepEqual(['a', 'd'].map(f.color), [null, GREEN]);
});
