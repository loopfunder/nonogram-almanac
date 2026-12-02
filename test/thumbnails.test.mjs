import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeThumbs, studyRows } from '../tools/make-thumbs.mjs';

test('a numbered preview survives filling and reopening, and a filled plate shows only a partial study', t => {
  const root = mkdtempSync(join(tmpdir(), 'almanac-plates-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL('../desk/items/', import.meta.url), join(root, 'desk/items'), { recursive: true });
  mkdirSync(join(root, 'pictures'));
  const svg = name => readFileSync(join(root, 'thumbs', name), 'utf8');
  makeThumbs({ root });
  const study = svg('slot-n004.svg');
  assert.match(study, /Study for Harbour buoy/);
  const rows = Array.from({ length: 10 }, (_, y) => '#'.repeat(y + 1).padEnd(10, '.'));
  const picturePath = join(root, 'pictures/n004.json');
  writeFileSync(picturePath, JSON.stringify({ id: 'n004', title: 'Ink & paper', rows }));
  assert.throws(() => makeThumbs({ root, check: true }), /out of date/);
  makeThumbs({ root });
  const plate = svg('n004.svg');
  assert.equal(svg('slot-n004.svg'), plate);
  assert.match(plate, /Ink &amp; paper/);
  const ink = plate.match(/<path d="([^"]+)" fill="#222d2a"/)[1];
  const cells = rows.map(line => Array(line.length).fill('.'));
  for (const [, x, y, length] of ink.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    cells[Number(y)].fill('#', Number(x), Number(x) + Number(length));
  }
  // Only the kept corner is inked: the preview never shows the finished picture.
  const shown = cells.map(line => line.join(''));
  assert.deepEqual(shown, studyRows(rows));
  assert.notDeepEqual(shown, rows);
  assert.ok(shown.join('').split('#').length - 1 < (rows.join('').split('#').length - 1) / 2);
  assert.match(plate, /partial study/);
  makeThumbs({ root, check: true });
  rmSync(picturePath);
  makeThumbs({ root });
  assert.equal(svg('slot-n004.svg'), study);
  assert.throws(() => svg('n004.svg'), { code: 'ENOENT' });
  makeThumbs({ root, check: true });
});
