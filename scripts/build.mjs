import { build } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
await mkdir(path.join(root, 'dist'), { recursive: true });
await build({
  entryPoints: [path.join(root, 'src/index.js')],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  outfile: path.join(root, 'dist/plugin.js'),
});
const files = {};
for (const file of [
  'manifest.json', 'i18n/en.json', 'icon.svg',
  'README.md', 'LICENSE', 'CHANGELOG.md',
]) {
  const contents = await readFile(path.join(root, file));
  // Git's Windows checkout conversion must not change an installable archive.
  files[file] = file.endsWith('.png')
    ? new Uint8Array(contents)
    : strToU8(contents.toString('utf8').replace(/\r\n/g, '\n'));
}
files['plugin.js'] = new Uint8Array(await readFile(path.join(root, 'dist/plugin.js')));
// ZIP stores local calendar fields, not a timezone. Keep those fields fixed.
const archive = zipSync(files, { level: 9, mtime: new Date(2026, 0, 1, 0, 0, 0) });
// The file follows the fork's name. The plugin ID stays that of the original, so
// installing over it keeps existing colors.
const name = `sp-rule-based-task-colors-${manifest.version}.zip`;
await mkdir(path.join(root, 'artifacts'), { recursive: true });
await writeFile(path.join(root, 'artifacts', name), archive);
const sha = createHash('sha256').update(archive).digest('hex');
await writeFile(
  path.join(root, 'artifacts', `${name}.sha256`),
  strToU8(`${sha}  ${name}\n`),
);
console.log(`${name} ${archive.length} bytes SHA-256 ${sha}`);
