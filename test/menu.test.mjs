import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerColorMenu } from '../src/menu.js';
import { PALETTE } from '../src/colors.js';
import english from '../i18n/en.json' with { type: 'json' };
import russian from '../i18n/ru.json' with { type: 'json' };

function fixture() {
  const entries = [];
  const writes = [];
  const snacks = [];
  const dialogs = [];
  let alive = true;
  let language = english;
  const api = {
    translate: (key) => language[key] || english[key] || key,
    registerTaskContextMenuEntry: (entry) => {
      const index = entries.findIndex((previous) => previous.id === entry.id);
      if (index < 0) entries.push(entry);
      else entries[index] = entry;
    },
    showSnack: (snack) => snacks.push(snack),
    openDialog: async (dialog) => {
      dialogs.push(dialog);
    },
  };
  const controller = {
    colors: new Map([['original', '#123456']]),
    setColor: async (id, color) => writes.push({ id, color }),
  };
  const doc = { getElementById: () => ({ querySelector: () => ({ value: '#abcdef' }) }) };
  const menu = registerColorMenu(api, controller, doc, () => alive);
  return {
    entries,
    writes,
    snacks,
    dialogs,
    controller,
    setLanguage: (next) => {
      language = next;
      menu.refresh();
    },
    stop: () => {
      alive = false;
    },
  };
}

test('eight presets and reset act on the clicked task immediately without a dialog', async () => {
  const f = fixture();
  assert.equal(f.entries.length, 10);
  assert.equal(new Set(f.entries.map((entry) => entry.id)).size, 10);
  for (const [name, color] of PALETTE) {
    const entry = f.entries.find((item) => item.id === `task-color-${name}`);
    assert.equal(entry.label, `Task color: ${english[name]}`);
    assert.deepEqual(entry.showFor, ['TASK', 'SUBTASK']);
    await entry.onClick({ taskId: 'original' });
    assert.deepEqual(f.writes.at(-1), { id: 'original', color });
  }
  await f.entries
    .find((entry) => entry.id === 'task-color-reset')
    .onClick({ taskId: 'child' });
  assert.deepEqual(f.writes.at(-1), { id: 'child', color: null });
  assert.equal(f.dialogs.length, 0);
});

test('repeat last color is session-only, accepts custom colors and survives reset and translation refresh', async () => {
  const f = fixture();
  const entry = (id) => f.entries.find((item) => item.id === id);
  assert.equal(entry('task-color-last'), undefined);
  await entry('task-color-custom').onClick({ taskId: 'original' });
  await f.dialogs[0].buttons[1].onClick();
  assert.equal(entry('task-color-last').label, 'Repeat last color (#abcdef)');
  await entry('task-color-reset').onClick({ taskId: 'original' });
  f.setLanguage(russian);
  assert.equal(f.entries.length, 11);
  assert.equal(entry('task-color-blue').label, 'Цвет задачи: Синий');
  assert.equal(entry('task-color-last').label, 'Повторить последний цвет (#abcdef)');
  await entry('task-color-last').onClick({ taskId: 'child' });
  assert.deepEqual(f.writes.at(-1), { id: 'child', color: '#abcdef' });
  assert.equal(f.dialogs.length, 1);
  f.setLanguage({});
  assert.equal(entry('task-color-blue').label, 'Task color: Blue');
  assert.equal(f.entries.length, 11);
  assert.equal(
    fixture().entries.find((item) => item.id === 'task-color-last'),
    undefined,
  );
});

test('a failed color choice does not become the last color', async () => {
  const f = fixture();
  await f.entries[0].onClick({ taskId: 'original' });
  f.controller.setColor = async () => {
    throw new Error('failed write');
  };
  await f.entries[1].onClick({ taskId: 'original' });
  assert.equal(
    f.entries.find((item) => item.id === 'task-color-last').label,
    'Repeat last color (#4285f4)',
  );
});

test('only custom opens a dialog; cancel does not write and apply retains the original task', async () => {
  const f = fixture();
  await f.entries
    .find((entry) => entry.id === 'task-color-custom')
    .onClick({ taskId: 'original' });
  const dialog = f.dialogs[0];
  assert.equal(dialog.buttons.length, 2);
  assert.match(dialog.htmlContent, /value="#123456"/);
  assert.doesNotMatch(dialog.htmlContent, /radio|fieldset/);
  assert.equal(dialog.buttons[0].onClick, undefined);
  assert.equal(f.writes.length, 0);
  await dialog.buttons[1].onClick();
  assert.deepEqual(f.writes, [{ id: 'original', color: '#abcdef' }]);
});

test('write failures surface an error; unloaded entries and open custom callbacks cannot write', async () => {
  const f = fixture();
  f.controller.setColor = async () => {
    throw new Error('test failure');
  };
  await f.entries[0].onClick({ taskId: 'original' });
  assert.equal(f.snacks.at(-1).type, 'ERROR');
  await f.entries
    .find((entry) => entry.id === 'task-color-custom')
    .onClick({ taskId: 'original' });
  f.stop();
  await f.dialogs[0].buttons[1].onClick();
  await f.entries[0].onClick({ taskId: 'child' });
  assert.equal(f.writes.length, 0);
  assert.equal(f.snacks.length, 1);
});
