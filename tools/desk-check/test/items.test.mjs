import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadProject, matchSlot, isSafePath, ITEM_ID_RE } from '../lib/common.mjs';
import { samplerItem } from '../../sampler-studies.mjs';
import { buildAllItems } from '../make-items.mjs';

const root = new URL('../../../', import.meta.url);
const project = loadProject(new URL('desk/project.json', root));
const itemsDir = new URL('desk/items/', root);
const files = readdirSync(itemsDir).sort();
const items = files.map((name) => JSON.parse(readFileSync(new URL(name, itemsDir), 'utf8')));

test('generated item files match the thirty open slots and three seed slots', () => {
  const ids = Array.from({ length: 33 }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);
  const originalFiles = files.filter(name => !/^n[12][0-9]{2}\.json$/.test(name));
  assert.deepEqual(originalFiles, ids.map((id) => `${id}.json`));
  assert.deepEqual(items.filter(item => ids.includes(item.item_id)), buildAllItems());
  for (const name of files.filter(name => !originalFiles.includes(name))) {
    const id = name.slice(0, -5);
    assert.deepEqual(items[files.indexOf(name)], samplerItem(id));
  }
  assert.equal(project.slug, 'nonogram-almanac');
  assert.ok(project.protected.includes('pictures/index.json'));
  assert.equal(matchSlot(project, 'pictures/n034.json'), null);
  for (const [index, id] of ids.entries()) {
    const entry = items[index];
    const level = index < 3 ? index : Math.floor((index - 3) / 10);
    assert.deepEqual(Object.keys(entry).sort(),
      ['acceptance', 'brief', 'check_kind', 'depends_on', 'detail', 'item_id', 'points', 'slot_path', 'spec', 'title']);
    assert.match(entry.item_id, ITEM_ID_RE);
    assert.equal(entry.item_id, id);
    assert.ok(entry.title.length > 0 && entry.title.length <= 120);
    assert.ok(entry.brief.length > 0 && entry.brief.length <= 12000);
    assert.ok(entry.acceptance.length > 0 && entry.acceptance.length <= 8000);
    assert.equal(entry.slot_path, `pictures/${id}.json`);
    assert.equal(isSafePath(entry.slot_path), null);
    assert.equal(matchSlot(project, entry.slot_path)?.itemId, id);
    assert.equal(entry.points, [1, 3, 6][level]);
    assert.equal(entry.check_kind, 'auto');
    assert.deepEqual(entry.depends_on, []);
    const { quality, ...geometry } = entry.spec;
    assert.deepEqual(geometry, { size: 10 + level * 5, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true });
    assert.deepEqual(quality, {
      patterns: [5, 6, 9][level], splitLines: index === 0 ? 6 : [7, 10, 16][level],
      clueKinds: [8, 12, 16][level], distance: [10, 13, 16][level],
    });
    const detail = entry.detail;
    assert.deepEqual(Object.keys(detail).sort(), ['effort', 'needs', 'preview', 'summary', 'tier']);
    assert.deepEqual(Object.keys(detail.effort).sort(), ['minutes', 'model', 'why']);
    assert.equal(detail.tier, ['starter', 'standard', 'showcase'][level]);
    assert.equal(detail.effort.model, ['light', 'standard', 'heavy'][level]);
    assert.ok(Number.isInteger(detail.effort.minutes) && detail.effort.minutes >= 1 && detail.effort.minutes <= 600);
    assert.ok(detail.effort.why.length > 0 && detail.effort.why.length <= 200);
    assert.ok(detail.summary.length >= 20 && detail.summary.length <= 600);
    assert.ok(detail.needs.length >= 1 && detail.needs.length <= 8);
    assert.ok(detail.needs.every(line => line.length > 0 && line.length <= 120 && !line.includes('\n')));
    assert.equal(detail.preview, `thumbs/slot-${id}.svg`);
    assert.equal(new Set(items.map(item => item.detail.summary)).size, items.length);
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
