#!/usr/bin/env node
// Publish an index from accepted picture files. Attribution comes from the
// newest adding commit in topological order, including remove/re-add cases.
// Only the desk App's commits may supply a Builder: ~name attribution.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPicture, IDS, loadSpec, pictureReference, readPictureText } from '../desk-check/nonogram.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NOREPLY_RE = /^(?:[0-9]+\+)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$/i;
const DESK_APP_RE = /^\d+\+loopfunder-desk\[bot\]@users\.noreply\.github\.com$/;
const BUILDER_LINE_RE = /^Builder: ~([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})$/;

export function handleFrom({ email, name }) {
  const m = NOREPLY_RE.exec(email ?? '');
  if (m) return m[1].toLowerCase();
  if (typeof name === 'string' && HANDLE_RE.test(name)) return name.toLowerCase();
  return null;
}

export function authorFrom({ email, name, message }) {
  if (DESK_APP_RE.test(email ?? '')) {
    for (const line of String(message ?? '').split(/\r?\n/)) {
      const m = BUILDER_LINE_RE.exec(line);
      if (m) return `~${m[1].toLowerCase()}`;
    }
  }
  return handleFrom({ email, name });
}

// git log output, one record per adding commit ("e-mail NUL name NUL message RS"), newest first
// (--topo-order: a commit is listed before its ancestors whatever its date says). The commit that
// added the file as it exists now is the first record.
export function parseLog(out) {
  const records = String(out).split('\x1e').map((r) => r.replace(/^\n/, '')).filter((r) => r.trim());
  const newest = records[0];
  if (!newest) return {};
  const [email, name, message] = newest.split('\0');
  return { email, name, message };
}

export function buildPicturesIndex(entries) {
  const pictures = [];
  const skipped = [];
  const existing = [];
  for (const { file, text, spec, seedPreview, ...credit } of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = file.replace(/\.json$/, '');
    const result = checkPicture(text, { expectedId: id, spec, existing });
    if (!result.ok) {
      skipped.push({ file, reason: result.errors[0] });
      continue;
    }
    const picture = JSON.parse(text);
    existing.push(pictureReference(file, picture.rows));
    const { size, filled, line_logic } = result.stats;
    pictures.push({
      ...picture, author: authorFrom(credit) ?? (seedPreview ? 'Loopfunder' : 'unknown'),
      size, filled, line_logic,
    });
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-pictures-index.mjs', pictures }, skipped };
}

export function addedBy(file, cwd = ROOT) {
  if (process.env.NONOGRAM_NO_GIT === '1' || !existsSync(join(cwd, '.git'))) return {};
  try {
    return parseLog(execFileSync('git', [
      'log', '--topo-order', '--diff-filter=A', '--format=%ae%x00%an%x00%B%x1e', '--', `pictures/${file}`,
    ], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    return {};
  }
}

function main() {
  const dir = join(ROOT, 'pictures');
  const specs = join(ROOT, 'desk/items');
  const entries = [];
  const hasHistory = existsSync(join(ROOT, '.git'));
  for (const [index, id] of IDS.entries()) {
    const file = `${id}.json`;
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    entries.push({
      file, text: readPictureText(path), spec: loadSpec(specs, id), seedPreview: !hasHistory && index < 3, ...addedBy(file),
    });
  }
  const { index, skipped } = buildPicturesIndex(entries);
  if (skipped.length) {
    for (const item of skipped) console.error(`Invalid picture ${item.file}: ${item.reason}`);
    process.exitCode = 1;
    return;
  }
  const next = `${JSON.stringify(index, null, 2)}\n`;
  const target = join(dir, 'index.json');
  const prev = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (process.argv.includes('--check')) {
    if (prev !== next) {
      console.error('pictures/index.json is out of date');
      process.exitCode = 1;
    }
    return;
  }
  if (prev !== next) writeFileSync(target, next);
  console.log(`pictures/index.json: ${index.pictures.length} pictures`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
