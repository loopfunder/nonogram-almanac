import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkPicture, pictureReference, loadSpec } from '../nonogram.mjs';

const spec = { size: 10, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true, quality: { patterns: 5, splitLines: 7, clueKinds: 8, distance: 10 } };
const id = 'n004';
const triangle = (lengths) => lengths.map((n) => '#'.repeat(n).padEnd(10, '.'));
const valid = { id, title: 'Stepped dune', rows: triangle([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]) };
// Exercise the original admission checks independently from the new floor.
const options = { expectedId: id, spec, archived: true };
const verify = (picture = valid, extra) => checkPicture(JSON.stringify(picture), { ...options, ...extra });

test('accepts a valid picture and both inclusive ink limits', () => {
  for (const [rows, filled] of [
    [valid.rows, 55],
    [triangle([10, 3, 3, ...Array(7).fill(2)]), 30],
    [triangle([10, ...Array(6).fill(7), 6, 6, 6]), 70],
  ]) {
    const result = verify({ ...valid, title: 'Café d’été', rows });
    assert.equal(result.ok, true, result.errors.join(' '));
    assert.deepEqual(result.stats, { size: 10, filled, line_logic: true, line_checks: result.stats.line_checks });
  }
});

test('rejects a second solution and treats an incomplete proof as a rejection', () => {
  // The full bottom rows and rightmost columns pin the frame, while the
  // top-left two by two diagonal can be swapped without changing clues.
  const rows = ['#........#', '.#.......#', '.........#', '........##', ...Array(6).fill('##########')];
  const many = verify({ ...valid, rows });
  assert.equal(many.ok, false);
  assert.match(many.errors[0], /more than one solution/);
  const unproven = verify(valid, { maxLineChecks: 1 });
  assert.equal(unproven.ok, false);
  assert.match(unproven.errors[0], /too large to verify/);
});

test('rejects malformed or noncanonical JSON encodings with one safe reason', () => {
  const good = JSON.stringify(valid);
  for (const [input, message] of [
    ['', /JSON/], ['null', /object/], ['[]', /object/],
    [good + '{}', /trailing/], [good.slice(0, -1) + ',}', /JSON/],
    [good.replace('"n004"', '"n004","\\u0069d":"n004"'), /duplicate key/],
    ['{"__proto__":{}}', /forbidden key/], ['{"title":{"constructor":1}}', /forbidden key/],
    ['{"rows":[[[[]]]]}', /nesting/], ['{"rows":[1e999]}', /number out of range/],
    ['{ "bad\\n<key>": 1, "bad\\n<key>": 2 }', /duplicate key/],
    [good.padEnd(4097, ' '), /4096 bytes/],
  ]) {
    const result = checkPicture(input, options);
    assert.equal(result.ok, false, input.slice(0, 80));
    assert.match(result.errors[0], message);
    assert.doesNotMatch(result.errors[0], /<key>|\n/);
  }
  assert.equal(checkPicture(good.padEnd(4096, ' '), options).ok, true);
});

test('rejects spoofed metadata, unsafe text, malformed grids, and every item rule violation', () => {
  for (const [change, message] of [
    [{ id: 'n034' }, /n001 to n033/], [{ id: 'n005' }, /must match/], [{ id: [] }, /n001 to n033/],
    [{ title: undefined }, /title/], [{ title: '   ' }, /title/], [{ title: 'Wind ' }, /title/],
    [{ note: '' }, /note/], [{ title: 'A'.repeat(61) }, /60/], [{ note: 'A'.repeat(201) }, /200/], [{ note: null }, /note/],
    [{ title: 'A\u202eB' }, /plain text/], [{ note: 'A\u0000B' }, /plain text/], [{ title: '\ud800' }, /plain text/],
    [{ note: 'A\u034f' }, /plain text/], [{ note: 'A\nB' }, /plain text/], [{ note: '<b>ink</b>' }, /plain text/],
    [{ note: 'https://example.com' }, /plain text/], [{ note: 'example.com' }, /web address/],
    [{ clues: [] }, /unknown field/], [{ author: 'someone' }, /unknown field/], [{ spec: { size: 10 } }, /unknown field/],
    [{ rows: '#####' }, /10 rows/], [{ rows: valid.rows.slice(1) }, /10 rows/],
    [{ rows: ['##########\n', ...valid.rows.slice(1)] }, /row 1/],
    [{ rows: ['#########＃', ...valid.rows.slice(1)] }, /row 1/],
    [{ rows: ['######### ', ...valid.rows.slice(1)] }, /row 1/],
    [{ rows: [null, ...valid.rows.slice(1)] }, /row 1/],
    [{ rows: [...valid.rows.slice(0, 9), '..........'] }, /row 10 is empty/],
    [{ rows: valid.rows.map((row) => row.slice(0, 9) + '.') }, /column 10 is empty/],
    [{ rows: triangle([10, 3, ...Array(8).fill(2)]) }, /29.*30.*70/],
    [{ rows: triangle([10, ...Array(7).fill(7), 6, 6]) }, /71.*30.*70/],
  ]) {
    const result = verify({ ...valid, ...change });
    assert.equal(result.ok, false, JSON.stringify(change));
    assert.match(result.errors[0], message, JSON.stringify(change));
  }
});

function orientations(rows) {
  const last = rows.length - 1;
  // Direct source coordinates, independent of the production rotation cycle.
  const maps = [
    (r, c) => [r, c], (r, c) => [r, last - c], (r, c) => [last - r, c],
    (r, c) => [last - r, last - c], (r, c) => [c, r], (r, c) => [c, last - r],
    (r, c) => [last - c, r], (r, c) => [last - c, last - r],
  ];
  return maps.flatMap((source) => [false, true].map((invert) => rows.map((row, r) =>
    [...row].map((_, c) => {
      const [i, j] = source(r, c);
      return invert !== (rows[i][j] === '#') ? '#' : '.';
    }).join(''))));
}

test('all sixteen transforms ignore title and note and report exact copies', () => {
  const rows = [
    '...##.....', '..####....', '..######..', '.########.', '#####..##.',
    '.####..##.', '..####....', '...####...', '....####..', '.....#####',
  ];
  const variations = orientations(rows);
  assert.equal(new Set(variations.map((grid) => grid.join('/'))).size, 16);
  const existing = [pictureReference('n001.json', rows)];
  for (const turned of variations) {
    const result = verify({ ...valid, title: 'Another title', note: 'New note', rows: turned }, { existing });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /copy of pictures\/n001\.json/);
  }
});

function scratch(t) {
  const dir = mkdtempSync(join(process.cwd(), '.test-nonogram-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const run = (...args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 30_000 });
const cli = 'tools/desk-check/nonogram.mjs';
const final = 'tools/desk-check/final.mjs';

test('CI mode uses the explicit base item and picture paths and the kit verdict', (t) => {
  const dir = scratch(t);
  const specs = join(dir, 'specs');
  const existing = join(dir, 'pictures');
  mkdirSync(specs);
  mkdirSync(existing);
  const item = (body) => writeFileSync(join(specs, 'n004.json'), JSON.stringify(body));
  item({ item_id: id, slot_path: 'pictures/n004.json', spec: { ...spec, size: 15 } });
  const gate = join(dir, 'gate.json');
  writeFileSync(gate, JSON.stringify({ kind: 'add', file: 'submission.json', item_id: id, path: 'pictures/n004.json' }));
  const submission = join(dir, 'submission.json');
  const sample = { ...valid, rows: JSON.parse(readFileSync(new URL('../../../pictures/n001.json', import.meta.url))).rows };
  writeFileSync(submission, JSON.stringify(sample));
  const check = () => run(cli, '--gate', gate, '--existing', existing, '--specs', specs, '--out', dir);
  const verdict = () => run(final, '--out', dir, '--stage', 'nonogram');
  assert.equal(check().status, 1);
  assert.match(verdict().stdout, /15 rows/);
  item({ item_id: id, slot_path: 'pictures/n004.json', spec: { ...spec, quality: { ...spec.quality, splitLines: 6 } } });
  writeFileSync(join(specs, 'n001.json'), JSON.stringify({ item_id: 'n001', slot_path: 'pictures/n001.json', spec }));
  assert.equal(check().status, 0);
  assert.equal(verdict().status, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, 'verdict.json'))).stats.filled, 45);
  const near = [sample.rows[0].replace('....', '...#'), ...sample.rows.slice(1)];
  writeFileSync(join(existing, 'n001.json'), JSON.stringify({ ...sample, id: 'n001', rows: near }));
  const nearResult = check();
  assert.equal(nearResult.status, 1);
  assert.match(nearResult.stdout, /too close to pictures\/n001\.json: 1 of 100 cells differ/);
  assert.equal(verdict().status, 1);
  writeFileSync(join(existing, 'n001.json'), JSON.stringify({ ...sample, id: 'n001' }));
  assert.match(check().stdout, /copy of pictures\/n001/);
  assert.equal(verdict().status, 1);
  writeFileSync(join(existing, 'n001.json'), '{');
  assert.match(check().stdout, /could not verify base picture n001/);
  writeFileSync(gate, JSON.stringify({ kind: 'add', file: '../other.json', item_id: id, path: 'pictures/n004.json' }));
  assert.match(check().stdout, /invalid add record/);
  assert.equal(verdict().status, 1);
});

test('the direct checker rejects bad bytes before JSON parsing', (t) => {
  const dir = scratch(t);
  const file = join(dir, 'n004.json');
  for (const [bytes, pattern] of [
    [Buffer.from([0xef, 0xbb, 0xbf, 0x7b]), /byte order mark/],
    [Buffer.from([0xc0, 0xaf]), /UTF-8/],
    [Buffer.from([0x00]), /NUL/],
    [Buffer.alloc(4097, 32), /too large/],
    [Buffer.alloc(0), /empty/],
  ]) {
    writeFileSync(file, bytes);
    const result = run(cli, file);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, pattern);
  }
  const destination = join(dir, 'source.json');
  writeFileSync(destination, JSON.stringify(valid));
  rmSync(file);
  symlinkSync(destination, file);
  const result = run(cli, file);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /regular file/);
});

test('missing, mismatched and invalid base specs have no permissive fallback', (t) => {
  const dir = scratch(t);
  const file = join(dir, 'n004.json');
  assert.throws(() => loadSpec(dir, 'n004'), /no item spec/);
  assert.throws(() => loadSpec(dir, '../n004'), /invalid item id/);
  for (const body of [
    '{', '[]', '{"item_id":"n005"}',
    JSON.stringify({ item_id: id, slot_path: 'pictures/n004.json', spec: { ...spec, size: 21 } }),
    JSON.stringify({ item_id: id, slot_path: 'pictures/n004.json', spec: { ...spec, max_filled_pct: 25 } }),
    JSON.stringify({ item_id: id, slot_path: 'pictures/n004.json', spec: { ...spec, no_empty_lines: 'true' } }),
  ]) {
    writeFileSync(file, body);
    assert.throws(() => loadSpec(dir, id), /desk\/items\/n004.json/);
  }
});

test('a maximum-size submitted file reaches the production search limit and fails closed', (t) => {
  const dir = scratch(t);
  const file = join(dir, 'n024.json');
  const rows = JSON.parse(readFileSync(new URL('../../../test/fixtures/budget-grid.json', import.meta.url), 'utf8'));
  const text = JSON.stringify({ id: 'n024', title: 'Budget stress fixture', rows }).padEnd(4096, ' ');
  writeFileSync(file, text);
  const existing = join(dir, 'peers');
  mkdirSync(existing);
  const result = run(cli, file, '--existing', existing);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /^REJECTED: too large to verify within 100000 line checks/m);
});

test('the three original seeds clear their reserved specs against fixed founding references', () => {
  const seeds = ['n001', 'n002', 'n003'].map(id => JSON.parse(readFileSync(`pictures/${id}.json`)));
  for (const picture of seeds) {
    const existing = seeds.filter(p => p !== picture).map(p => pictureReference(p.id + '.json', p.rows));
    const result = checkPicture(JSON.stringify(picture), {
      expectedId: picture.id, spec: loadSpec('desk/items', picture.id), existing,
    });
    assert.ok(result.ok, result.errors.join(' '));
  }
});
