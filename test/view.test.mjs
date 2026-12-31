import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutomation } from '../src/automation.js';
import { createController } from '../src/controller.js';
import { createView, datePeriods, readDay, shownColors } from '../src/view.js';

const RED = '#ff0000';
const BLUE = '#0000ff';
const GREEN = '#00ff00';
const day = { today: '2026-12-30', offset: 0, now: new Date('2026-12-30T12:00').getTime(), weekStart: 1 };
const overdue = { type: 'due', value: 'overdue', color: RED };
const today = { type: 'due', value: 'today', color: GREEN };
const invoice = { type: 'contains', value: 'invoice', color: BLUE };
const at = (text) => new Date(text).getTime();
const show = (tasks, { colors = {}, hand = [], rules = [], inherit = false } = {}) =>
  Object.fromEntries(shownColors({ tasks, colors: new Map(Object.entries(colors)), hand: new Set(hand), rules, inherit, day }));

const due = (task, on = day) => datePeriods(on)(task)?.due;
const deadline = (task, on = day) => datePeriods(on)(task)?.deadline;

test('due dates: day, time, later start of day, done, missing and malformed dates', () => {
  assert.deepEqual(due({ dueDay: '2026-12-29' }), ['overdue']);
  assert.deepEqual(due({ dueWithTime: at('2026-12-29T23:59') }), ['overdue']);
  // Like the app: a task from earlier today is due today, not overdue.
  assert.ok(due({ dueWithTime: at('2026-12-30T00:01') }).includes('today'));
  assert.ok(due({ dueWithTime: at('2026-12-30T02:00') }, { ...day, today: '2026-12-29', offset: 4 * 3600000 }).includes('today'));
  assert.equal(due({ dueDay: '2026-12-29', isDone: true }), undefined);
  for (const task of [{}, { dueDay: null }, { dueDay: 'soon' }]) assert.deepEqual(due(task), []);
});

test('periods: week start, month end and year end', () => {
  // Wednesday 30 December 2026: the week ends on Sunday 3 January.
  const cases = {
    '2026-12-30': ['today', 'thisWeek', 'next7Days', 'thisMonth', 'next30Days'],
    '2026-12-31': ['tomorrow', 'thisWeek', 'next7Days', 'thisMonth', 'next30Days'],
    '2027-01-03': ['thisWeek', 'next7Days', 'next30Days'],
    '2027-01-04': ['next7Days', 'nextWeek', 'next30Days'],
    '2027-01-05': ['next7Days', 'nextWeek', 'next30Days'],
    '2027-01-06': ['nextWeek', 'next30Days'],
    '2027-01-10': ['nextWeek', 'next30Days'],
    '2027-01-11': ['next30Days'],
    '2027-01-28': ['next30Days'],
    '2027-01-29': [],
  };
  for (const [date, periods] of Object.entries(cases)) {
    assert.deepEqual(due({ dueDay: date }), periods, date);
    assert.deepEqual(deadline({ deadlineDay: date }), periods, date);
  }
  const sunday = { ...day, weekStart: 0 };
  assert.deepEqual(due({ dueDay: '2027-01-02' }, sunday), ['thisWeek', 'next7Days', 'next30Days']);
  assert.deepEqual(due({ dueDay: '2027-01-03' }, sunday), ['next7Days', 'nextWeek', 'next30Days']);
  // On the last day of the week, tomorrow is next week.
  assert.deepEqual(due({ dueDay: '2027-01-04' }, { ...day, today: '2027-01-03' }), ['tomorrow', 'next7Days', 'nextWeek', 'thisMonth', 'next30Days']);
  assert.deepEqual(due({ dueDay: '2028-02-29' }, { ...day, today: '2028-02-01' }), ['thisMonth', 'next30Days']);
});

test('deadlines: a time that has passed is overdue, and due dates are separate', () => {
  assert.deepEqual(deadline({ deadlineWithTime: at('2026-12-30T11:59') }), ['overdue']);
  assert.ok(deadline({ deadlineWithTime: at('2026-12-30T12:01') }).includes('today'));
  assert.deepEqual(deadline({ dueDay: '2026-12-29' }), []);
  const rules = [{ type: 'deadline', value: 'today', color: RED }, { type: 'deadline', value: 'thisWeek', color: BLUE }];
  const tasks = [{ id: 'a', deadlineDay: '2026-12-30' }, { id: 'b', deadlineDay: '2026-12-31' }, { id: 'c', dueDay: '2026-12-30' }];
  assert.deepEqual(show(tasks, { rules }), { a: RED, b: BLUE });
  assert.deepEqual(show(tasks, { rules: rules.toReversed() }), { a: BLUE, b: BLUE });
});

test('the first day of the week is read only when a rule needs it', async () => {
  let reads = 0;
  const api = {
    getDayContext: async () => ({ todayStr: '2026-12-30', startOfNextDayDiffMs: 0 }),
    getAppState: async () => { reads++; return { globalConfig: { localization: { firstDayOfWeek: 0 } } }; },
  };
  assert.equal((await readDay(api)).weekStart, 1);
  assert.equal(reads, 0);
  assert.equal((await readDay(api, { needsWeek: true })).weekStart, 0);
});

test('the day follows the host, or its start-of-day setting on older hosts', async () => {
  const now = at('2026-12-30T03:00');
  assert.deepEqual(await readDay({ getDayContext: async () => ({ todayStr: '2026-01-01', startOfNextDayDiffMs: 5 }) }, { now }), { today: '2026-01-01', offset: 5, now, weekStart: 1 });
  const old = (misc) => readDay({ getAppState: async () => ({ globalConfig: { misc } }) }, { now });
  assert.equal((await old({ startOfNextDayTime: '04:30' })).today, '2026-12-29');
  assert.equal((await old({ startOfNextDay: 2 })).today, '2026-12-30');
  assert.equal((await old(undefined)).today, '2026-12-30');
  assert.equal((await readDay({}, { now })).today, '2026-12-30');
});

test('due date rules follow the list order and never replace a color set by hand', () => {
  const task = { id: 'a', title: 'Invoice', dueDay: '2026-12-01' };
  assert.deepEqual(show([task], { colors: { a: BLUE }, rules: [overdue, invoice] }), { a: RED });
  assert.deepEqual(show([task], { colors: { a: BLUE }, rules: [invoice, overdue] }), { a: BLUE });
  // An older task whose title rule was never applied still shows as overdue.
  assert.deepEqual(show([task], { rules: [invoice, overdue] }), { a: RED });
  assert.deepEqual(show([task], { colors: { a: GREEN }, hand: ['a'], rules: [overdue] }), { a: GREEN });
  assert.deepEqual(show([task], { hand: ['a'], rules: [overdue] }), {});
  assert.deepEqual(show([{ ...task, dueDay: '2026-12-30' }], { rules: [overdue, today] }), { a: GREEN });
});

test('subtasks copy the color their parent shows only when switched on and nothing else applies', () => {
  const tasks = [
    { id: 'p', title: 'x', dueDay: '2026-12-01' },
    { id: 'plain', parentId: 'p', title: 'x' },
    { id: 'ruled', parentId: 'p', title: 'x' },
    { id: 'reset', parentId: 'p', title: 'x' },
    { id: 'orphan', parentId: 'gone', title: 'x' },
  ];
  const options = { colors: { ruled: BLUE }, hand: ['reset'], rules: [overdue] };
  assert.deepEqual(show(tasks, { ...options, inherit: true }), { ruled: BLUE, p: RED, plain: RED });
  assert.deepEqual(show(tasks, options), { ruled: BLUE, p: RED });
  // A rule matches this older subtask, but was not applied to it yet.
  tasks[1].title = 'Invoice';
  assert.deepEqual(show(tasks, { ...options, rules: [overdue, invoice], inherit: true }), { ruled: BLUE, p: RED });
});

test('end to end: due and copied colors are shown but not saved, and hand-set colors hold', async (t) => {
  const shared = new Map();
  const tasks = [
    { id: 'p', title: 'x', created: 1, tagIds: [], dueDay: '2000-01-01' },
    { id: 's', title: 'x', created: 1, tagIds: [], parentId: 'p' },
  ];
  const api = {
    getTasks: async () => structuredClone(tasks),
    loadSyncedData: async (key) => shared.get(key) ?? null,
    persistDataSynced: async (raw, key) => { shared.set(key, raw); },
    showSnack() {}, translate: (key) => key,
  };
  let painted;
  const controller = createController(api, (colors, hand) => view.setColors(colors, hand));
  const automation = createAutomation(api, controller);
  const view = createView(api, automation.loadRules, (colors) => { painted = Object.fromEntries(colors); });
  t.after(() => controller.stop());
  await Promise.all([controller.refresh(), automation.refresh(), view.refresh()]);
  assert.equal(view.needsClock, false);
  await automation.saveRules([overdue], { inherit: true });
  await view.refresh();
  assert.equal(view.needsClock, true);
  assert.deepEqual(painted, { p: RED, s: RED });
  assert.equal([...shared.keys()].some((key) => key.startsWith('task/')), false);
  assert.equal((await automation.loadRules()).inherit, true);

  await automation.manual('s', null);
  assert.deepEqual(painted, { p: RED });
  await automation.manual('p', GREEN);
  assert.deepEqual(painted, { p: GREEN });
  // The hand-set color ends when the task changes, and the due date rule applies again.
  tasks[0].title = 'y';
  await Promise.all([automation.refresh(), view.refresh()]);
  assert.deepEqual(painted, { p: RED });
  tasks[0].isDone = true;
  await view.refresh();
  assert.deepEqual(painted, { p: GREEN });
});

test('a hand-set color holds until the task changes; then due dates apply, and undo keeps the hand flag', async (t) => {
  const shared = new Map([['task/a', JSON.stringify({ v: 1, color: GREEN, auto: false, hand: true })], ['task/b', JSON.stringify({ v: 1, color: GREEN, auto: false, hand: true })]]);
  const tasks = ['a', 'b'].map((id) => ({ id, title: 'x', created: 1, tagIds: [], dueDay: '2000-01-01' }));
  const api = {
    getTasks: async () => structuredClone(tasks),
    loadSyncedData: async (key) => shared.get(key) ?? null,
    persistDataSynced: async (raw, key) => { shared.set(key, raw); },
    showSnack() {}, translate: (key) => key,
  };
  let painted;
  const controller = createController(api, (colors, hand) => view.setColors(colors, hand));
  const automation = createAutomation(api, controller);
  const view = createView(api, automation.loadRules, (colors) => { painted = Object.fromEntries(colors); });
  t.after(() => controller.stop());
  const refresh = () => Promise.all([controller.refresh(), automation.refresh(), view.refresh()]);
  await refresh();
  await automation.saveRules([overdue]);
  await refresh();
  assert.deepEqual(painted, { a: GREEN, b: GREEN });
  tasks[0].title = 'y';
  await refresh();
  assert.deepEqual(painted, { a: RED, b: GREEN });
  await automation.saveRules([{ type: 'contains', value: 'x', color: BLUE }, overdue]);
  await view.refresh();
  await automation.bulk(await automation.plan());
  assert.equal(painted.b, BLUE);
  await automation.undo();
  assert.equal(JSON.parse(shared.get('task/b')).hand, true);
  assert.equal(painted.b, GREEN);
});

test('a slow refresh cannot overwrite a newer one', async () => {
  let slow = true;
  const old = [{ id: 'a', title: 'x', dueDay: '2000-01-01' }];
  const api = { getTasks: async () => {
    if (!slow) return [];
    slow = false;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return old;
  } };
  let painted;
  const view = createView(api, async () => ({ rules: [overdue], inherit: false }), (colors) => { painted = [...colors]; });
  view.setColors(new Map(), new Set());
  await Promise.all([view.refresh(), view.refresh()]);
  assert.deepEqual(painted, []);
});
