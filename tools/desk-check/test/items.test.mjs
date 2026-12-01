import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadProject, matchSlot, isSafePath, ITEM_ID_RE } from '../lib/common.mjs';
import { buildAllItems } from '../make-items.mjs';

const root = new URL('../../../', import.meta.url);
const project = loadProject(new URL('desk/project.json', root));
const itemsDir = new URL('desk/items/', root);
const files = readdirSync(itemsDir).sort();
const items = files.map((name) => JSON.parse(readFileSync(new URL(name, itemsDir), 'utf8')));

test('generated item files match the thirty open slots and three seed slots', () => {
  const ids = Array.from({ length: 33 }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);
  assert.deepEqual(files, ids.map((id) => `${id}.json`));
  assert.deepEqual(items, buildAllItems());
  assert.equal(project.slug, 'nonogram-almanac');
  assert.ok(project.protected.includes('pictures/index.json'));
  assert.equal(matchSlot(project, 'pictures/n034.json'), null);
  for (const [index, id] of ids.entries()) {
    const entry = items[index];
    const level = index < 3 ? index : Math.floor((index - 3) / 10);
    assert.deepEqual(Object.keys(entry).sort(),
      ['acceptance', 'brief', 'check_kind', 'depends_on', 'item_id', 'points', 'slot_path', 'spec', 'title']);
    assert.match(entry.item_id, ITEM_ID_RE);
    assert.equal(entry.item_id, id);
    assert.ok(entry.title.length > 0 && entry.title.length <= 120);
    assert.ok(entry.brief.length > 0 && entry.brief.length <= 12000);
    assert.ok(entry.acceptance.length > 0 && entry.acceptance.length <= 8000);
    assert.equal(entry.slot_path, `pictures/${id}.json`);
    assert.equal(isSafePath(entry.slot_path), null);
    assert.equal(matchSlot(project, entry.slot_path)?.itemId, id);
    assert.equal(entry.points, (level + 1) * 10);
    assert.equal(entry.check_kind, 'auto');
    assert.deepEqual(entry.depends_on, []);
    assert.deepEqual(entry.spec, { size: 10 + level * 5, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true });
    assert.ok(entry.brief.includes(`node tools/desk-check/local.mjs ${entry.slot_path}`));
    assert.ok(entry.acceptance.includes('ACCEPTED'));
  }
});

test('desk vocabulary has the requested fields and display limits', () => {
  const words = JSON.parse(readFileSync(new URL('desk/words.json', root), 'utf8'));
  assert.deepEqual(Object.keys(words).sort(), ['built_many', 'built_one', 'item_many', 'item_one', 'site_label', 'slug', 'summary', 'title', 'whole_name']);
  assert.equal(words.slug, project.slug);
  assert.match(words.summary, /^[^.]+\. [^.]+\.$/);
  for (const [key, value] of Object.entries(words)) {
    if (key !== 'summary') assert.match(value, new RegExp(`^[A-Za-z0-9 -]{1,${key === 'site_label' ? 40 : 30}}$`));
  }
});
