import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { loadProject, matchSlot } from '../tools/desk-check/lib/common.mjs';
import { loadSpec } from '../tools/desk-check/nonogram.mjs';
import { renderThumb } from '../tools/make-thumbs.mjs';

const project = loadProject('desk/project.json');
const run = (...args) => spawnSync(process.execPath, ['tools/make-items.mjs', ...args], { encoding: 'utf8' });
const protectedIds = new Set(Array.from({ length: 33 }, (_, i) => 'n' + String(i + 1).padStart(3, '0')));

test('founding commissions, seed pictures, byline records and licences keep their original bytes', () => {
  const paths = ['LICENSE', 'LICENSE-PICTURES', 'NOTICE', 'desk/kit.json', 'desk/legacy.json'];
  for (const id of protectedIds) paths.push('desk/items/' + id + '.json');
  for (const id of ['n001', 'n002', 'n003']) paths.push('pictures/' + id + '.json');
  const digest = createHash('sha256');
  for (const path of paths.sort()) {
    digest.update(path + '\n' + createHash('sha256').update(readFileSync(path)).digest('hex') + '\n');
  }
  assert.equal(digest.digest('hex'), '354c69231be84205d48450b08e23377d2a65ca54a56c2956aaff93b92864090b');
});

// Seed previews are generated, not founding data: since Dec 2 every built plate's
// preview is a partial study, so no published thumbnail shows a puzzle's answer.
test('seed previews are the generated partial studies of the seed pictures', () => {
  for (const id of ['n001', 'n002', 'n003']) {
    const item = JSON.parse(readFileSync('desk/items/' + id + '.json', 'utf8'));
    const picture = JSON.parse(readFileSync('pictures/' + id + '.json', 'utf8'));
    const preview = readFileSync('thumbs/' + id + '.svg', 'utf8');
    assert.equal(preview, renderThumb(item, picture));
    assert.equal(readFileSync('thumbs/slot-' + id + '.svg', 'utf8'), preview);
    const ink = preview.match(/<path d="([^"]*)" fill="#222d2a"/)[1];
    const shown = [...ink.matchAll(/h(\d+)v1/g)].reduce((sum, [, n]) => sum + Number(n), 0);
    assert.ok(shown < picture.rows.join('').split('#').length - 1, id);
  }
});

test('the desk grammar admits exactly the original folios and the two hundred sampler folios', () => {
  for (let i = 0; i <= 999; i++) {
    const id = 'n' + String(i).padStart(3, '0');
    const match = matchSlot(project, 'pictures/' + id + '.json');
    assert.equal(match?.itemId ?? null, protectedIds.has(id) || (i >= 100 && i < 300) ? id : null, id);
  }
});

test('the generator emits stable, exclusive, commissioned pairs of plates and editorial studies', t => {
  const root = mkdtempSync(join(tmpdir(), 'almanac-growth-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const emit = count => run('--count', String(count), '--out', root);
  assert.equal(emit(2).status, 0);
  assert.throws(() => loadSpec(join(root, 'desk/items'), 'n102'), /no item spec/);
  const first = join(root, 'desk/items/n100.json');
  const stamp = statSync(first).mtimeMs;
  const original = readFileSync(first);
  assert.equal(emit(200).status, 0);
  assert.equal(emit(200).status, 0);
  assert.deepEqual(readFileSync(first), original);
  assert.equal(statSync(first).mtimeMs, stamp);
  const specs = join(root, 'desk/items');
  const names = readdirSync(specs).sort();
  assert.equal(names.length, 200);
  const titles = new Set(), targets = new Set(), studies = new Set();
  for (const [i, name] of names.entries()) {
    const item = JSON.parse(readFileSync(join(specs, name)));
    const id = item.item_id;
    assert.equal(id, 'n' + (100 + i));
    assert.equal(name, id + '.json');
    assert.ok(!protectedIds.has(id));
    assert.equal(matchSlot(project, item.slot_path)?.itemId, id);
    assert.deepEqual(loadSpec(specs, id), item.spec);
    assert.equal(item.detail.preview, 'thumbs/slot-' + id + '.svg');
    const svg = readFileSync(join(root, item.detail.preview), 'utf8');
    assert.ok(svg.includes('<path') && Buffer.byteLength(svg) < 20000);
    assert.equal(item.check_kind, 'auto');
    assert.ok(item.detail.needs.length && item.detail.effort.minutes > 0);
    titles.add(item.title);
    targets.add(JSON.stringify(item.spec));
    studies.add(svg.match(/<g id="study">([\s\S]*?)<\/g>/)?.[1]);
  }
  assert.deepEqual([titles.size, targets.size, studies.size], [200, 200, 200]);
  writeFileSync(first, 'occupied');
  assert.notEqual(emit(200).status, 0);
  assert.equal(readFileSync(first, 'utf8'), 'occupied');
  writeFileSync(first, JSON.stringify(JSON.parse(original).spec));
  assert.throws(() => loadSpec(specs, 'n100'), /must identify/);
  writeFileSync(first, readFileSync(join(specs, 'n101.json')));
  assert.throws(() => loadSpec(specs, 'n100'), /must identify/);
  assert.notEqual(emit(201).status, 0);
  assert.notEqual(run('--count', '1').status, 0);
  assert.ok(!existsSync(join(root, 'pictures')));
});
