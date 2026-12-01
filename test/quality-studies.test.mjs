import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPicture, pictureReference } from '../tools/desk-check/nonogram.mjs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const references = ['n001', 'n002', 'n003'].map(id =>
  pictureReference(id + '.json', JSON.parse(read('pictures/' + id + '.json')).rows));
for (const id of ['n004', 'n014', 'n024']) {
  test(id + ' accepts the drawn study and rejects its simplified study', () => {
    const spec = JSON.parse(read('desk/items/' + id + '.json')).spec;
    const options = { expectedId: id, spec, existing: references };
    const good = checkPicture(read('test/fixtures/studies/' + id + '.json'), options);
    assert.equal(good.ok, true, good.errors.join(' '));
    const lazy = checkPicture(read('test/fixtures/studies/lazy-' + id + '.json'), options);
    assert.equal(lazy.ok, false);
    assert.match(lazy.errors[0], /split|run|pattern|clue/i);
  });
}
test('the revised sailboat teaching plate clears a full starter commission', () => {
  const spec = JSON.parse(read('desk/items/n004.json')).spec;
  const result = checkPicture(read('test/fixtures/studies/second-sail.json'), {expectedId: 'n004', spec, existing: references});
  assert.equal(result.ok, true, result.errors.join(' '));
});

test('the catalogue opens a commission on removal and keeps founding folios reserved', async () => {
  const { illustrateIndex } = await import('../tools/registry/registry-format.mjs');
  const items = ['n001', 'n004'].map(id => JSON.parse(read('desk/items/' + id + '.json')));
  const filled = illustrateIndex({ pictures: [{ id: 'n004' }] }, items, ['n001']);
  assert.deepEqual(filled.openSlots, []);
  assert.equal(filled.pictures[0].preview, 'thumbs/n004.svg');
  assert.equal(filled.pictures[0].tier, 'starter');
  assert.deepEqual(illustrateIndex({ pictures: [] }, items, ['n001']).openSlots, [items[1]]);
});
