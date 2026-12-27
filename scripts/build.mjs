import { mkdirSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { assets, headers } from './assets.mjs';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const files = assets();
files.set(
  '_headers',
  '/*\n' +
    Object.entries(headers)
      .map(([key, value]) => '  ' + key + ': ' + value + '\n')
      .join('')
);
// Do not upload stale files. Ask the maintainer to inspect unexpected contents.
mkdirSync(dist, { recursive: true });
if (lstatSync(dist).isSymbolicLink()) throw Error('Do not use linked build folders.');
for (const name of readdirSync(dist)) {
  const stat = lstatSync(join(dist, name));
  if (!files.has(name) || !stat.isFile() || stat.nlink !== 1)
    throw Error('Review unexpected dist contents before building.');
}
for (const [name, value] of files) writeFileSync(join(dist, name), value);
console.log('Built ' + files.size + ' reviewed training assets.');
