import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeColor,
  readColor,
  colorCss,
  escapeHtml,
} from '../src/colors.js';

const encodeColor = (color) => JSON.stringify({ v: 1, color });

test('only hex colors enter persisted state and CSS', () => {
  assert.equal(normalizeColor(' #AbC '), '#aabbcc');
  for (const value of [
    'red',
    '#12',
    '#abcdef; } body {color:red',
    'url(https://example.test)',
    {},
    null,
  ]) {
    assert.equal(normalizeColor(value), null);
  }
  assert.equal(readColor(encodeColor('#aabbcc')), '#aabbcc');
  for (const value of [
    null,
    '{',
    '{"v":2,"color":"#ffffff"}',
    '{"v":1,"color":{}}',
    encodeColor(null),
  ]) {
    assert.equal(readColor(value), null);
  }
});

test('CSS owns only the chosen row in all interaction states and respects forced colors', () => {
  const css = colorCss(
    new Map([
      ['parent', '#aabbcc'],
      ['bad', 'red; }'],
    ]),
    (s) => s,
  );
  assert.match(css, /forced-colors: none/);
  assert.match(
    css,
    /task\[data-task-id="parent"\] > swipe-block/,
  );
  assert.match(css, /> swipe-block > \.inner-wrapper > \.inner-wrapper > \.first-line/);
  assert.doesNotMatch(css, /> \.box/);
  assert.doesNotMatch(css, /:not\(|:hover/);
  assert.match(css, /background: color-mix\([^;]+ !important;/);
  assert.doesNotMatch(css, /bad|outline:|--task-c-bg:/);
  assert.equal(
    colorCss(new Map(), (s) => s),
    '',
  );
});

test('dialog strings are escaped before entering host HTML', () => {
  assert.equal(
    escapeHtml('<input "x" & \'y\'>'),
    '&lt;input &quot;x&quot; &amp; &#39;y&#39;&gt;',
  );
});

test('strength and saturation change the shown color; anything unreadable gives the default', () => {
  const tint = (look, color = '#ff0000') => colorCss(new Map([['a', color]]), (s) => s, look).match(/#\w{6} \d+%/)[0];
  assert.deepEqual([70, undefined, NaN, '55', -5, 900].map((strength) => tint({ strength, saturation: 100 })), ['70', '20', '20', '20', '10', '100'].map((n) => `#ff0000 ${n}%`));
  assert.equal(tint(undefined), '#af1616 20%');
  assert.equal(tint({ saturation: 60 }), '#af1616 20%');
  assert.equal(tint({ saturation: 0 }), '#363636 20%');
  assert.equal(tint({ saturation: 50 }), '#9b1b1b 20%');
  assert.equal(tint({ saturation: 60 }, '#000000'), '#000000 20%');
  assert.equal(tint({ saturation: 0 }, '#ffffff'), '#ffffff 20%');
});
