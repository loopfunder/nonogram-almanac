import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPicture, loadSpec, pictureReference } from '../tools/desk-check/nonogram.mjs';

const rows = JSON.parse(readFileSync('pictures/n001.json')).rows;
const peer = pictureReference('n001.json', rows);
test('one changed square on an enlarged mirrored plate still measures below the slot distance', () => {
  const doubled = rows.flatMap(row => Array(2).fill([...row].reverse().map(cell => cell.repeat(2)).join('')));
  doubled[0] = '#' + doubled[0].slice(1);
  const spec = loadSpec('desk/items', 'n024');
  const result = checkPicture(JSON.stringify({ id: 'n024', title: 'Changed plate', rows: doubled }),
    { expectedId: 'n024', spec, existing: [peer] });
  assert.match(result.errors[0] ?? '', /n001.json.*9 of 3600.*16 percent/);
});

test('each quality limit names the shortfall even for a uniquely solvable picture', () => {
  const text = JSON.stringify({ id: 'n004', title: 'Test sail', rows });
  const quality = { patterns: 5, splitLines: 6, clueKinds: 8, distance: 10 };
  const spec = { size: 10, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true, quality };
  for (const [name, value, reason] of [
    ['patterns', 10, /9 distinct column patterns.*10.*add 1/],
    ['splitLines', 7, /6 lines with separated runs.*7.*add 1/],
    ['clueKinds', 15, /14 different ordered clues.*15.*add 1/],
  ]) {
    const result = checkPicture(text, { expectedId: 'n004', spec: { ...spec, quality: { ...quality, [name]: value } } });
    assert.match(result.errors[0], reason);
  }
  assert.ok(checkPicture(text, { expectedId: 'n004', spec }).ok);
  const invalid = { ...spec };
  delete invalid.quality;
  assert.match(checkPicture(text, { expectedId: 'n004', spec: invalid }).errors[0], /quality/);
});

test('only an exact archived file in publication can use the old floor', async t => {
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const { checkFile } = await import('../tools/desk-check/nonogram.mjs');
  const root = mkdtempSync(join(tmpdir(), 'archived-plate-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const specs = join(root, 'desk/items'), existing = join(root, 'pictures');
  mkdirSync(specs, { recursive: true });
  mkdirSync(existing);
  const file = join(existing, 'n004.json');
  const text = JSON.stringify({ id: 'n004', title: 'Archived sail', rows });
  const quality = { patterns: 5, splitLines: 7, clueKinds: 8, distance: 10 };
  const item = { item_id: 'n004', slot_path: 'pictures/n004.json',
    spec: { size: 10, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true, quality } };
  writeFileSync(file, text);
  writeFileSync(join(specs, 'n004.json'), JSON.stringify(item));
  writeFileSync(join(root, 'desk/legacy.json'), JSON.stringify({ n004: createHash('sha256').update(text).digest('hex') }));
  const options = { file, itemId: 'n004', specs, existing, skipPath: file };
  assert.equal(checkFile({ ...options, published: true }).accepted, true);
  assert.equal(checkFile(options).accepted, false);
  writeFileSync(file, text + '\n');
  assert.equal(checkFile({ ...options, published: true }).accepted, false);
});

test('a lower tier must meet an existing higher tier plate’s distance', () => {
  const size = rows.length;
  const changed = rows.map((line, r) => [...line].map((cell, c) => {
    const index = r * size + c;
    if (r === 2) return '#';
    return index >= 86 && index < 92 ? (cell === '#' ? '.' : '#') : cell;
  }).join(''));
  const teaching = JSON.stringify({ id: 'n004', title: 'Teaching reference', rows: changed });
  assert.match(checkPicture(teaching, { expectedId: 'n004', spec: loadSpec('desk/items', 'n004') }).errors[0],
    /6 lines with separated runs/);
  const text = JSON.stringify({ id: 'n004', title: 'Test sail', rows });
  const spec = { size, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true,
    quality: { patterns: 5, splitLines: 6, clueKinds: 8, distance: 10 } };
  const compare = distance => checkPicture(text, { expectedId: 'n004', spec,
    existing: [pictureReference('n024.json', changed, distance)] });
  assert.ok(compare(10).ok);
  assert.match(compare(16).errors[0], /n024.json.*468 of 3600.*16 percent/);
});
