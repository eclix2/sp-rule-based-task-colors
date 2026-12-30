import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutomation } from '../src/automation.js';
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
  f.automation = createAutomation(api, controller);
  f.save = (rules) => f.automation.saveRules(rules);
  f.color = (id) => JSON.parse(shared.get(`task/${id}`) || 'null')?.color ?? null;
  f.add = async (task) => { tasks.push({ title: '', tagIds: [], projectId: 'p', created: Date.now(), ...task }); await f.automation.refresh(); };
  f.edit = async (id, change) => { Object.assign(tasks.find((t) => t.id === id), change); await f.automation.refresh(); };
  return f;
}
const high = (color = RED) => ({ type: 'priority', value: '3', color });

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
  assert.deepEqual(cleanRules([contains('  '), contains(' a '), { type: 'tag', value: '', color: RED }, { type: 'priority', value: '9', color: RED }, { type: 'nope', value: 'a', color: RED }, contains('a', 'red'), null]), [contains('a')]);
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
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'new', title: 'Invoice 2' });
  await f.add({ id: 'other', title: 'Lunch' });
  assert.equal(f.color('new'), BLUE);
  assert.equal(f.color('old'), null);
  assert.equal(f.shared.has('task/other'), false);
});

test('a task created empty and named afterwards is colored; renaming away clears the rule color', async () => {
  const f = fixture();
  await f.automation.refresh();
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

test('priority rules match numbers only and follow the list order like any other rule', async () => {
  assert.equal(ruleColor([high()], { title: '', priority: 3 }), RED);
  for (const priority of [undefined, null, '3', 1, 99]) assert.equal(ruleColor([high()], { title: '', priority }), null);
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice'), high()]);
  await f.add({ id: 'a', title: 'Invoice', priority: 3 });
  assert.equal(f.color('a'), BLUE);
  await f.save([high(), contains('invoice')]);
  assert.equal(f.color('a'), RED);
  await f.edit('a', { priority: null });
  assert.equal(f.color('a'), BLUE);
  await f.edit('a', { title: 'Lunch' });
  assert.equal(f.color('a'), null);
});

test('switched-on priority colors from older versions become rules at the bottom of the list', async () => {
  const f = fixture({ tasks: [
    { id: 'old', title: 'x', tagIds: [], priority: 3, created: 1 },
    { id: 'manual', title: 'x', tagIds: [], priority: 3, created: 1 },
  ] });
  f.shared.set('priority/settings', JSON.stringify({ enabled: true, palette: { 1: '#111111', 2: 'bad', 3: RED } }));
  f.shared.set('rules/settings', JSON.stringify({ v: 1, since: 5, rules: [contains('invoice')] }));
  f.shared.set('task/old', JSON.stringify({ v: 1, color: RED, auto: true, revision: 'r' }));
  f.shared.set('task/manual', JSON.stringify({ v: 1, color: GREEN }));
  const { rules } = await f.automation.loadRules();
  assert.deepEqual(rules, [contains('invoice'), high(), { type: 'priority', value: '2', color: '#fbbc04' }, { type: 'priority', value: '1', color: '#111111' }]);
  await f.automation.refresh();
  assert.deepEqual([f.color('old'), f.color('manual')], [RED, GREEN]);
  // Deleting the migrated rules is final, and clears the colors they set.
  await f.save([contains('invoice')]);
  assert.deepEqual((await f.automation.loadRules()).rules, [contains('invoice')]);
  assert.deepEqual([f.color('old'), f.color('manual')], [null, GREEN]);
});

test('switched-off priority colors are not migrated, and their last colors stay until the task changes', async () => {
  const f = fixture({ tasks: [{ id: 'old', title: 'x', tagIds: [], priority: 3, created: 1 }] });
  f.shared.set('priority/settings', JSON.stringify({ enabled: false, palette: {} }));
  f.shared.set('task/old', JSON.stringify({ v: 1, color: RED, auto: true, revision: 'r' }));
  await f.automation.refresh();
  assert.deepEqual((await f.automation.loadRules()).rules, []);
  assert.equal(f.color('old'), RED);
  await f.edit('old', { priority: null });
  assert.equal(f.color('old'), null);
});

test('a hand-set color survives refresh, saving rules and restart, until the task changes and a rule matches', async () => {
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  await f.automation.manual('a', GREEN);
  await f.automation.refresh();
  assert.equal(f.color('a'), GREEN);
  const restarted = fixture({ shared: f.shared, tasks: f.tasks });
  await restarted.automation.refresh();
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
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Lunch' });
  f.tasks[0].title = 'Invoice';
  await f.automation.manual('a', GREEN);
  await f.automation.refresh();
  assert.equal(f.color('a'), GREEN);
});

test('resetting a color by hand also holds until the task changes', async () => {
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  await f.automation.manual('a', null);
  await f.automation.refresh();
  assert.equal(f.color('a'), null);
});

test('rules are saved and reloaded; broken data gives no rules', async () => {
  const f = fixture();
  await f.save([contains(' invoice '), contains('')]);
  const next = fixture({ shared: f.shared });
  assert.deepEqual((await next.automation.loadRules()).rules, [contains('invoice')]);
  f.shared.set('rules/settings', 'broken');
  assert.deepEqual((await next.automation.loadRules()).rules, []);
});

test('tasks added and renamed while the plugin was not running are picked up at startup', async () => {
  const f = fixture({ tasks: [{ id: 'old', title: 'Invoice', tagIds: [], created: 1 }] });
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'named', title: 'Lunch' });
  await f.automation.manual('named', GREEN);
  f.tasks.push({ id: 'offline', title: 'Invoice', tagIds: [], created: Date.now() + 1000 });
  f.tasks[1].title = 'Invoice';
  const next = fixture({ shared: f.shared, tasks: f.tasks });
  await next.automation.refresh();
  assert.equal(next.color('offline'), BLUE);
  assert.equal(next.color('named'), BLUE);
  assert.equal(next.color('old'), null);
});

test('changing a rule color updates its tasks; deleting the rule clears them', async () => {
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  await f.save([contains('invoice', RED)]);
  assert.equal(f.color('a'), RED);
  await f.save([]);
  assert.equal(f.color('a'), null);
});

test('a failed write is retried by the next event', async () => {
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  f.fail = 'task/a';
  await assert.rejects(f.add({ id: 'a', title: 'Invoice' }));
  f.fail = undefined;
  await f.automation.refresh();
  assert.equal(f.color('a'), BLUE);
});

test('bulk rules color only matching unfinished tasks and can be undone', async () => {
  const f = fixture({ tasks: [
    { id: 'a', title: 'Invoice', tagIds: [], created: 1, priority: 3 },
    { id: 'b', title: 'Lunch', tagIds: [], created: 1, priority: 3 },
    { id: 'c', title: 'Invoice', tagIds: [], created: 1, isDone: true },
    { id: 'd', title: 'Invoice', tagIds: [], created: 1 },
  ] });
  f.shared.set('task/d', `{"v":1,"color":"${GREEN}"}`);
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  const plan = await f.automation.plan(false);
  assert.deepEqual(plan.changes.map((c) => [c.id, c.manual]), [['a', false], ['d', true]]);
  assert.equal((await f.automation.bulk(plan)).applied, 2);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(f.color), [BLUE, null, null, BLUE]);
  assert.equal((await f.automation.plan(false)).changes.length, 0);
  assert.equal((await f.automation.undo()).applied, 2);
  await f.automation.refresh();
  assert.deepEqual(['a', 'd'].map(f.color), [null, GREEN]);
});

test('a repeating task that the app backdates is still new', async () => {
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'repeat', title: 'Invoice', created: 1 });
  assert.equal(f.color('repeat'), BLUE);
});

test('a task that is deleted and brought back keeps what it had', async () => {
  const f = fixture({ tasks: [
    { id: 'manual', title: 'Invoice', tagIds: [], created: 1 },
    { id: 'plain', title: 'Invoice', tagIds: [], created: 1 },
  ] });
  f.shared.set('task/manual', JSON.stringify({ v: 1, color: GREEN }));
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  const gone = f.tasks.splice(0);
  await f.automation.refresh();
  f.tasks.push(...gone);
  await f.automation.refresh();
  assert.deepEqual([f.color('manual'), f.color('plain')], [GREEN, null]);
  await f.edit('manual', { title: 'Invoice 2' });
  assert.equal(f.color('manual'), BLUE);
});

test('rule colors stay while the saved rules are missing or unreadable', async () => {
  const f = fixture();
  await f.automation.refresh();
  await f.save([contains('invoice')]);
  await f.add({ id: 'a', title: 'Invoice' });
  const saved = f.shared.get('rules/settings');
  for (const broken of [null, 'broken', '{"v":2}']) {
    if (broken === null) f.shared.delete('rules/settings'); else f.shared.set('rules/settings', broken);
    await f.automation.refresh();
    assert.equal(f.color('a'), BLUE);
  }
  f.shared.set('rules/settings', saved);
  await f.automation.refresh();
  assert.equal(f.color('a'), BLUE);
});

test('saving rules switches the old priority setting off', async () => {
  const f = fixture();
  f.shared.set('priority/settings', JSON.stringify({ enabled: true, palette: { 3: RED } }));
  await f.save((await f.automation.loadRules()).rules);
  assert.equal(JSON.parse(f.shared.get('priority/settings')).enabled, false);
  assert.equal((await f.automation.loadRules()).rules.length, 3);
});
