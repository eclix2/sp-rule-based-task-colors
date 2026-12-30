import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { registerColorMenu } from '../src/menu.js';
import { PALETTE } from '../src/colors.js';
import english from '../i18n/en.json' with { type: 'json' };

const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

/** `host: false` mimics an app whose dialog markup no longer matches. */
function fixture({ current, host = true } = {}) {
  const { document: doc, Event } = new JSDOM('<main></main>').window;
  const main = doc.querySelector('main');
  const f = { entries: new Map(), writes: [], snacks: [], opened: 0, isOpen: false, alive: true, language: {} };
  const api = {
    translate: (key) => f.language[key] || english[key] || key,
    registerTaskContextMenuEntry: (entry) => f.entries.set(entry.id, entry),
    showSnack: (snack) => f.snacks.push(snack.type),
    openDialog: (cfg) => new Promise((resolve) => {
      f.opened++;
      f.isOpen = true;
      const tag = host ? 'plugin-dialog' : 'div';
      main.innerHTML = `<${tag}>${cfg.htmlContent}<mat-dialog-actions><button>${cfg.buttons[0].label}</button></mat-dialog-actions></${tag}>`;
      f.close = () => { main.innerHTML = ''; f.isOpen = false; resolve(); };
      main.querySelector('mat-dialog-actions button').addEventListener('click', f.close);
    }),
  };
  f.controller = {
    getColor: (id) => (id === 'a' ? current : undefined),
    setColor: async (id, color) => f.writes.push([id, color]),
  };
  f.menu = registerColorMenu(api, f.controller, doc, () => f.alive);
  f.open = async (taskId = 'a') => { f.done = f.entries.get('task-color').onClick({ taskId }); await tick(); };
  f.swatch = (name) => doc.querySelector(`button[aria-label="${name}"]`);
  f.custom = (value) => { const input = doc.querySelector('input[type="color"]'); input.value = value; input.dispatchEvent(new Event('change')); };
  f.pressed = () => [...doc.querySelectorAll('[aria-pressed="true"]')].map((b) => b.getAttribute('aria-label'));
  return f;
}

test('the task menu has one entry, for tasks and subtasks, which follows the language', () => {
  const f = fixture();
  assert.deepEqual([...f.entries.values()].map((e) => [e.label, e.showFor]), [['Task color…', ['TASK', 'SUBTASK']]]);
  f.language = { colorMenu: 'Aufgabenfarbe' };
  f.menu.refresh();
  assert.deepEqual([...f.entries.values()].map((e) => e.label), ['Aufgabenfarbe']);
});

test('every swatch, no color and a custom color apply to the clicked task and close the dialog', async () => {
  const f = fixture();
  for (const [name, color] of PALETTE) {
    await f.open();
    f.swatch(english[name]).click();
    await f.done;
    assert.deepEqual(f.writes.at(-1), ['a', color]);
  }
  await f.open('b');
  f.swatch('No color').click();
  await f.done;
  assert.deepEqual(f.writes.at(-1), ['b', null]);
  await f.open();
  f.custom('#abcdef');
  await f.done;
  assert.deepEqual(f.writes.at(-1), ['a', '#abcdef']);
  assert.equal(f.isOpen, false);
});

test('the current color is marked, also when it is not a preset; closing changes nothing', async () => {
  for (const [current, name] of [['#00d000', 'Green'], ['#123456', 'Other color'], [undefined, 'No color']]) {
    const f = fixture({ current });
    await f.open();
    assert.deepEqual(f.pressed(), [name]);
    f.close();
    await f.done;
    assert.equal(f.writes.length, 0);
  }
});

test('if the dialog cannot be closed for the user, the color is still set', async () => {
  const f = fixture({ host: false });
  await f.open();
  f.swatch('Blue').click();
  await tick();
  assert.deepEqual(f.writes, [['a', '#0020ff']]);
  assert.equal(f.isOpen, true);
});

test('a second click does not open a second dialog; failures and unloading are safe', async () => {
  const f = fixture();
  await f.open();
  f.entries.get('task-color').onClick({ taskId: 'b' });
  assert.equal(f.opened, 1);
  f.controller.setColor = async () => { throw new Error('disk'); };
  f.swatch('Blue').click();
  await f.done;
  assert.deepEqual(f.snacks, ['ERROR']);
  await f.open();
  f.alive = false;
  f.swatch('Blue').click();
  await f.done;
  await f.open();
  assert.equal(f.opened, 2);
  assert.deepEqual([f.writes.length, f.snacks.length], [0, 1]);
});
