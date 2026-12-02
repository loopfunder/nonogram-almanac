#!/usr/bin/env node
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { SAMPLER_IDS } from './desk-check/nonogram.mjs';
import { samplerItem } from './sampler-studies.mjs';
import { renderThumb } from './make-thumbs.mjs';

const project = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const projectDirs = new Set(['desk', 'thumbs', 'pictures', 'shots', 'docs', 'tools', 'src', 'test', '_site', '.git', '.github']);
function outputDirectory(path) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info) {
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Expected a plain output directory: ' + path);
    return;
  }
  outputDirectory(dirname(path));
  mkdirSync(path, { recursive: true });
}

function sameFile(path, bytes) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return false;
  if (!info.isFile() || info.size !== bytes.length || !readFileSync(path).equals(bytes)) {
    throw new Error('Output already occupied: ' + path);
  }
  return true;
}

export function emit(count, out) {
  if (!Number.isSafeInteger(count) || count < 1 || count > SAMPLER_IDS.length || !out) {
    throw new Error('Use --count 1..200 and --out <temporary output root>');
  }
  const root = resolve(out);
  let ancestor = root;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const canonical = resolve(realpathSync(ancestor), relative(ancestor, root));
  const top = relative(project, canonical).split(sep)[0].toLowerCase();
  if (!top || projectDirs.has(top) || existsSync(join(root, 'desk/project.json'))) {
    throw new Error('Choose a separate temporary output root');
  }
  outputDirectory(root);
  const items = SAMPLER_IDS.slice(0, count).map(samplerItem);
  const files = items.flatMap(item => [
    [join(root, 'desk/items', item.item_id + '.json'), Buffer.from(JSON.stringify(item, null, 2) + '\n')],
    [join(root, item.detail.preview), Buffer.from(renderThumb(item, null))],
  ]);
  for (const folder of ['desk', 'desk/items', 'thumbs']) outputDirectory(join(root, folder));
  const pending = files.filter(([path, bytes]) => !sameFile(path, bytes));
  for (const [path, bytes] of pending) {
    const temporary = join(dirname(path), '.plate-' + randomUUID());
    writeFileSync(temporary, bytes, { flag: 'wx' });
    try {
      // Link a complete file into place, without replacing a concurrent writer.
      linkSync(temporary, path);
    } catch (error) {
      if (error.code !== 'EEXIST' || !sameFile(path, bytes)) throw error;
    } finally {
      unlinkSync(temporary);
    }
  }
  return items.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { count: { type: 'string' }, out: { type: 'string' } } });
    const count = /^[1-9][0-9]*$/.test(values.count) ? Number(values.count) : NaN;
    console.log(emit(count, values.out) + ' commissions and editorial studies verified');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

