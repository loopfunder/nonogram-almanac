import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as edition from '../src/main.js';

test('each unfinished plate prints a partial study in the actual ink positions', async () => {
  assert.equal(typeof edition.studyRows, 'function');
  for (const id of ['n001', 'n002', 'n003']) {
    const { rows } = JSON.parse(await readFile(new URL(`../pictures/${id}.json`, import.meta.url)));
    const preview = edition.studyRows(rows);
    assert.deepEqual(preview.map(row => row.length), rows.map(row => row.length));
    assert.notDeepEqual(preview, rows);
    assert.ok(preview.join('').includes('#'));
    for (const [index, pixel] of [...preview.join('')].entries()) {
      if (pixel === '#') assert.equal(rows.join('')[index], '#');
    }
  }
});
