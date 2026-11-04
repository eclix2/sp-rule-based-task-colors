import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import manifest from '../manifest.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };
import english from '../i18n/en.json' with { type: 'json' };
import russian from '../i18n/ru.json' with { type: 'json' };

test('release identity, translations and original icon are complete and isolated', () => {
  assert.equal(manifest.id, 'sp-task-color-plugin');
  assert.equal(manifest.name, 'Task Colors');
  assert.equal(manifest.version, pkg.version);
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.dependencies, undefined);
  assert.deepEqual(manifest.i18n.languages, ['en', 'ru']);
  assert.ok(manifest.hooks.includes('languageChange'));
  assert.deepEqual(Object.keys(russian).sort(), Object.keys(english).sort());
  assert.equal(english.customMenu, 'Custom task color…');
  assert.ok(english.saved.includes('app’s'));
  for (const dictionary of [english, russian]) {
    for (const value of Object.values(dictionary)) {
      assert.equal(typeof value, 'string');
      assert.ok(value.trim().length > 0);
      assert.ok(!value.includes('\uFFFD'));
    }
  }
  const svg = readFileSync(new URL(`../${manifest.icon}`, import.meta.url), 'utf8');
  assert.match(svg, /viewBox="0 0 32 32"/);
  assert.doesNotMatch(svg, /script|href=|foreignObject|https?:\/\/(?!www.w3.org)/i);
});
