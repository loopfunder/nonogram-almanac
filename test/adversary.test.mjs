import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseNameStatusZ } from '../tools/desk-check/gate.mjs';
import { buildPicturesIndex } from '../tools/registry/build-pictures-index.mjs';
import { canonicalKey, checkPicture, loadSpec, pictureReference } from '../tools/desk-check/nonogram.mjs';
import { countSolutions, deriveClues } from '../tools/desk-check/lib/nonogram-solver.mjs';

const spec = loadSpec('desk/items', 'n004');

function cluesFor(bitmap) {
  const lengths = (line) => Array.from(line.matchAll(/#+/g), ([run]) => run.length);
  return {
    rows: bitmap.map(lengths),
    columns: Array.from(bitmap[0], (_, col) => lengths(bitmap.map(row => row[col]).join(''))),
  };
}

// Enumerate whole strings for each line. Place one complete row at a time,
// discarding it if any partial column is no longer a prefix of a legal string.
function legalLines(width, clues) {
  const result = [];
  for (let mask = 0; mask < 2 ** width; mask++) {
    const line = mask.toString(2).padStart(width, '0').replaceAll('0', '.').replaceAll('1', '#');
    if (line.split('.').filter(Boolean).map(run => run.length).join(',') === clues.join(',')) result.push(line);
  }
  return result;
}

function referenceCount({ rows, columns }) {
  const options = rows.map(runs => legalLines(columns.length, runs));
  const prefixes = columns.map(runs => {
    const possible = new Set();
    for (const line of legalLines(rows.length, runs)) {
      for (let end = 1; end <= rows.length; end++) possible.add(line.slice(0, end));
    }
    return possible;
  });
  let solutions = 0;
  function place(r, partial) {
    if (r === rows.length) {
      solutions++;
      return;
    }
    for (const line of options[r]) {
      const next = partial.map((prefix, c) => prefix + line[c]);
      if (next.every((prefix, c) => prefixes[c].has(prefix))) place(r + 1, next);
      if (solutions >= 2) return;
    }
  }
  place(0, Array(columns.length).fill(''));
  return solutions;
}

function check(rows, fields = {}, settings = {}) {
  return checkPicture(JSON.stringify({ id: 'n004', title: 'Ink study', rows, ...fields }),
    { expectedId: 'n004', spec, archived: true, ...settings });
}

// The solid foot and right edge force the lower staircase. Only the small
// core can branch. At most ten split lines keep this fixture below the
// showcase commissioning floor at every iteration.
function frame(core) {
  return Array.from({ length: 20 }, (_, r) => {
    if (r >= 12) return '#'.repeat(20);
    if (r >= 5) return '#'.repeat(r - 3).padStart(20, '.');
    return (core[r] ?? '').padEnd(19, '.') + '#';
  });
}

test('independent row enumerator agrees on 1024 distinct puzzles and their original uniqueness verdicts', t => {
  const seen = new Set();
  let unique = 0, ambiguous = 0, impossible = 0;
  for (let i = 0; i < 1024; i++) {
    const width = 4 + i % 2;
    const height = 4 + (i >> 1) % 2;
    // Odd multiplier permutes bit patterns, including their low 16 bits.
    const bits = Math.imul(i + 29, 0x9e3779b1) >>> 0;
    const core = Array.from({ length: height }, (_, r) =>
      Array.from({ length: width }, (_, c) => bits & (1 << (r * width + c)) ? '#' : '.').join(''));
    const key = core.join('/');
    assert.ok(!seen.has(key));
    seen.add(key);
    const clues = cluesFor(core);
    const expected = referenceCount(clues);
    assert.deepEqual(deriveClues(core), clues, key);
    assert.equal(countSolutions(clues).solutions, expected, key);
    const result = check(frame(core), { id: 'n003' }, { expectedId: 'n003', spec: loadSpec('desk/items', 'n003') });
    if (expected === 1) {
      unique++;
      assert.ok(result.ok, key + ' ' + result.errors.join(' '));
    } else {
      ambiguous++;
      assert.equal(expected, 2);
      assert.match(result.errors[0], /more than one solution/, key);
    }
    // Also compare clue sets without a supplied solution.
    const altered = { ...clues, columns: [clues.columns[0].length ? [] : [1], ...clues.columns.slice(1)] };
    const count = referenceCount(altered);
    assert.equal(countSolutions(altered).solutions, count, key);
    if (count === 0) impossible++;
  }
  assert.ok(unique && ambiguous && impossible === 1024);
  t.diagnostic(`${unique} unique, ${ambiguous} ambiguous, ${impossible} inconsistent clue sets`);
});

const slots = ['n004', 'n014', 'n024'];
const seeds = ['n001', 'n002', 'n003'].map(id => JSON.parse(readFileSync('pictures/' + id + '.json')));
const existing = seeds.map(p => pictureReference(p.id + '.json', p.rows));

function forSlot(id, rows, fields = {}, options = {}) {
  return check(rows, { id, ...fields }, { expectedId: id, spec: loadSpec('desk/items', id), archived: true, existing, ...options });
}

// A full first row fixes the tops of all single-run columns.
function skyline(size, ink) {
  const patterns = Math.ceil(size / 4);
  const steps = Array.from({ length: patterns - 1 }, (_, i) => i + 1);
  const middle = size - patterns;
  const rest = ink - size - steps.reduce((sum, n) => sum + n, 0);
  const heights = [...steps, ...Array.from({ length: middle }, (_, i) =>
    Math.floor((rest + i) / middle)), size];
  return Array.from({ length: size }, (_, r) => heights.map(h => h > r ? '#' : '.').join(''));
}

test('every tier accepts the two ink endpoints and rejects a single cell beyond either', () => {
  for (const [i, size] of [10, 15, 20].entries()) {
    const min = Math.ceil(size ** 2 * 0.3), max = Math.floor(size ** 2 * 0.7);
    for (const ink of [min - 1, min, min + 1, max - 1, max, max + 1]) {
      const result = forSlot(slots[i], skyline(size, ink));
      if (ink < min || ink > max) assert.match(result.errors[0], /percent ink/);
      else assert.equal(result.stats?.filled, ink, result.errors.join(' '));
    }
    const wrongSize = size === 10 ? 15 : 10;
    assert.match(forSlot(slots[i], skyline(wrongSize, wrongSize ** 2 / 2)).errors[0], /exactly.*rows/);
  }
});

const drawing = skyline(10, 45);
const draft = { id: 'n004', title: 'Étude', rows: drawing };
const verifyText = text => checkPicture(text, { expectedId: 'n004', spec, archived: true, existing });

test('text and JSON boundaries preserve honest Unicode, including supplementary letters', () => {
  for (const [field, max] of [['title', 60], ['note', 200]]) {
    for (const length of [1, max - 1, max]) {
      assert.equal(check(drawing, { [field]: '𐐀'.repeat(length) }).ok, true);
    }
    for (const value of ['', '𐐀'.repeat(max + 1), '   ', '!', ' A', 'A ', 'A\nB',
      'A\u200bB', 'A\u00a0B', 'A\uFE0FB', 'a.1', '//', '😶', '\u0301', '\udc00', 1, null]) {
      assert.equal(check(drawing, { [field]: value }).ok, false, field + ' ' + JSON.stringify(value));
    }
    for (const value of [`A .,!?&+()'’“”"–—-`, 'e\u0301', '3', 'É. Ça va', 'A..B']) {
      assert.equal(check(drawing, { [field]: value }).ok, true, value);
    }
  }
  const raw = JSON.stringify(draft);
  for (const length of [4095, 4096, 4097]) {
    assert.equal(verifyText(raw + ' '.repeat(length - Buffer.byteLength(raw))).ok, length <= 4096);
  }
  assert.ok(verifyText('\t\r\n ' + raw.replace('Étude', '\\u00c9tude') + '\r\n').ok);
  for (const rawBad of [raw + 'null', raw + '//end', raw.slice(0, -1) + ',}',
    raw.replace('"title"', '"title":1,"t\\u0069tle"'), raw.replace('"title"', '"prototype"'),
    raw.replace('"title"', '"constructor"'), raw.replace('"title"', '"__proto__"'),
    raw.replace('"Étude"', '1e999'), raw.replace('"Étude"', 'NaN'), raw.replace('"Étude"', '"\\q"'),
    '[' + raw + ']', '[]', 'null', '1', '{}', ...['title', 'id', 'rows'].map(key =>
      JSON.stringify(Object.fromEntries(Object.entries(draft).filter(([name]) => name !== key))))]) {
    assert.equal(verifyText(rawBad).ok, false);
  }
  for (const id of ['n000', 'n034', 'N004', 'n04', 'n005']) assert.equal(check(drawing, { id }).ok, false);
  for (const field of ['author', 'clues', 'size', 'spec', 'asset', 'maxLineChecks']) {
    assert.match(check(drawing, { [field]: 1 }).errors[0], /unknown field/);
  }
  for (const rows of [drawing.slice(1), [...drawing, drawing[0]], ['#'.repeat(9), ...drawing.slice(1)],
    ['#'.repeat(11), ...drawing.slice(1)], ['#'.repeat(9) + '＃', ...drawing.slice(1)],
    ['.'.repeat(10), ...Array(9).fill('##########')], Array(10).fill('#########.')]) {
    assert.equal(check(rows).ok, false);
  }
  for (const id of ['n001', 'n033']) {
    const size = loadSpec('desk/items', id).size;
    assert.ok(forSlot(id, skyline(size, size ** 2 / 2)).ok);
  }
});

test('dotted words compare the base letters even when an accent is decomposed', () => {
  for (const field of ['title', 'note']) {
    for (const value of ['Café.art', 'Cafe\u0301.art', 'q\u0307.art']) {
      assert.match(check(drawing, { [field]: value }).errors[0] ?? '', /dotted/);
    }
    assert.ok(check(drawing, { [field]: 'Cafe\u0301. Art' }).ok);
  }
});

function variations(grid) {
  const n = grid.length;
  const outputs = [];
  for (const swap of [false, true]) {
    for (const reverseRows of [false, true]) {
      for (const reverseCols of [false, true]) {
        for (const invert of [false, true]) {
          outputs.push(grid.map((line, r) => Array.from(line, (_, c) => {
            const y = reverseRows ? n - 1 - r : r, x = reverseCols ? n - 1 - c : c;
            const cell = swap ? grid[x][y] : grid[y][x];
            return invert ? (cell === '#' ? '.' : '#') : cell;
          }).join('')));
        }
      }
    }
  }
  return outputs;
}

function enlarge(rows, factor) {
  return rows.flatMap(row => Array(factor).fill([...row].map(cell => cell.repeat(factor)).join('')));
}

test('all 48 seed orientations and inversions are rejected with changed metadata', () => {
  for (const [i, seed] of seeds.entries()) {
    for (const rows of variations(seed.rows)) {
      assert.equal(canonicalKey(rows), canonicalKey(seed.rows));
      assert.equal(forSlot(slots[i], rows, { note: 'A new label' }).ok, false);
    }
  }
});

test('a uniformly enlarged seed is the same artwork, including turns and reversed ink', () => {
  for (const rows of variations(enlarge(seeds[0].rows, 2))) {
    assert.equal(canonicalKey(rows), canonicalKey(seeds[0].rows));
    assert.equal(forSlot('n024', rows).ok, false);
  }
  // Both files can be enlarged from the same underlying drawing by different factors.
  const small = ['#....', '##...', '###..', '####.', '#####'];
  assert.equal(canonicalKey(enlarge(small, 2)), canonicalKey(enlarge(small, 3)));
  const changed = enlarge(seeds[0].rows, 2);
  changed[0] = changed[0].slice(0, 7) + '#' + changed[0].slice(8);
  assert.notEqual(canonicalKey(changed), canonicalKey(seeds[0].rows));
  assert.match(forSlot('n024', changed, {}, { archived: false }).errors[0], /n001.json.*normalized squares/);
  const sameSize = pictureReference('n025.json', enlarge(seeds[0].rows, 2));
  assert.match(forSlot('n024', changed, {}, { existing: [sameSize] }).errors[0],
    /too close to pictures\/n025\.json: 1 of 400 cells differ/);
});

test('publication checks merged pictures together after concurrent independent submissions', () => {
  const entries = [['n004', drawing], ['n005', drawing], ['n006', skyline(10, 46)]].map(([id, rows]) => ({
    file: id + '.json', spec, archived: true, text: JSON.stringify({ id, title: 'Picture ' + id, rows }),
  }));
  const { index, skipped } = buildPicturesIndex(entries);
  assert.equal(index.pictures.length, 1);
  assert.match(skipped[0].reason, /copy of pictures\/n004/);
  assert.match(skipped[1].reason, /too close to pictures\/n004\.json: 1 of 100 cells differ/);
});

test('the gate bounds change-list input before tokenization', () => {
  assert.throws(() => parseNameStatusZ('M\0README.md\0'.repeat(400)), /too large/);
});

test('the final verdict requires an explicit stage even for malformed stage-less records', t => {
  const dir = mkdtempSync(join(process.cwd(), '.test-adversary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'verdict.json'), JSON.stringify({ accepted: true, item_id: 'n004' }));
  assert.equal(spawnSync(process.execPath, ['tools/desk-check/final.mjs', '--out', dir]).status, 1);
});

test('byte-level CLI gives controlled rejections within the wall limit', t => {
  const dir = mkdtempSync(join(process.cwd(), '.test-adversary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'n004.json');
  const run = () => spawnSync(process.execPath, ['tools/desk-check/nonogram.mjs', file],
    { encoding: 'utf8', timeout: 20_000 });
  const raw = JSON.stringify(draft);
  for (const [bytes, reason] of [
    [Buffer.from([0xf0, 0x9f, 0x92]), /UTF-8/], [Buffer.from([0xed, 0xa0, 0x80]), /UTF-8/],
    [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(raw)]), /byte order mark/],
    [Buffer.from(raw + '\0'), /NUL/], [Buffer.from(raw, 'utf16le'), /UTF-8|NUL/],
    [Buffer.alloc(0), /empty/], [Buffer.from('['.repeat(2048) + ']'.repeat(2048)), /nesting/],
    [Buffer.from(raw.replace('"Étude"', '[{}]')), /nesting/],
  ]) {
    writeFileSync(file, bytes);
    const result = run();
    assert.equal(result.status, 1, String(result.error ?? result.stderr));
    assert.match(result.stdout, reason);
    assert.equal(result.stderr, '');
  }
  truncateSync(file, 64 * 1024 * 1024); // sparse file; no large allocation needed
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stdout, /too large/);
  assert.equal(result.stderr, '');
});

test('the last allowed evaluation can complete a proof, one fewer must reject', () => {
  const full = check(drawing);
  assert.ok(full.ok);
  const limit = full.stats.line_checks;
  assert.ok(check(drawing, {}, { maxLineChecks: limit }).ok);
  assert.match(check(drawing, {}, { maxLineChecks: limit - 1 }).errors[0], /too large to verify/);
});

test('invalid caller budgets fail closed and the rejection reports the actual ceiling', () => {
  for (const maxLineChecks of [NaN, 'unlimited', -1, 0.5]) {
    const proof = countSolutions(cluesFor(drawing), { maxLineChecks });
    assert.equal(proof.solutions, null);
    assert.equal(proof.lineChecks, 0);
  }
  const rows = JSON.parse(readFileSync('test/fixtures/budget-grid.json'));
  const result = forSlot('n024', rows, {}, { maxLineChecks: 100001 });
  assert.match(result.errors[0], /within 100000 line checks/);
});

test('blank, solid and repeating checkerboard grids fail their respective checks', () => {
  for (const row of ['..........', '##########']) {
    assert.equal(forSlot('n004', Array(10).fill(row)).ok, false);
  }
  const checkerboard = Array.from({ length: 10 }, (_, r) => (r % 2 ? '.#' : '#.').repeat(5));
  assert.match(forSlot('n004', checkerboard).errors[0], /too simple/);
});

test('the reported intersecting bands are uniquely solvable but too simple', () => {
  const bands = ['##########', ...Array(9).fill('###.......')];
  assert.equal(referenceCount(cluesFor(bands)), 1);
  assert.match(forSlot('n004', bands, { title: 'A' }).errors[0],
    /too simple: found 2 distinct row patterns and 2 distinct column patterns; use at least 3 of each/);
});

test('the reported one-pixel edits of the sailboat fail under all sixteen forms', () => {
  for (const [r, c] of [[0, 3], [4, 5]]) {
    const nearSeed = seeds[0].rows.slice();
    const row = nearSeed[r];
    nearSeed[r] = row.slice(0, c) + (row[c] === '#' ? '.' : '#') + row.slice(c + 1);
    assert.equal(referenceCount(cluesFor(nearSeed)), 1);
    for (const rows of variations(nearSeed)) {
      assert.match(forSlot('n004', rows, { title: 'New' }).errors[0],
        /too close to pictures\/n001\.json: 1 of 100 cells differ/);
    }
  }
});

test('each size rejects below five percent and accepts at the first allowed cell count', () => {
  for (const [i, size] of [10, 15, 20].entries()) {
    const cells = size * size;
    const baseInk = cells * 0.4;
    const name = ['n005.json', 'n015.json', 'n025.json'][i];
    const base = pictureReference(name, skyline(size, baseInk));
    const limit = Math.ceil(cells * 0.05);
    // Extra ink only adds cells. No turn or mirror can beat the ink count
    // difference, and inversion would put the base at 60 percent ink.
    const below = forSlot(slots[i], skyline(size, baseInk + limit - 1), {}, { existing: [base] });
    assert.ok(below.errors[0]?.includes(`too close to pictures/${name}: ${limit - 1} of ${cells} cells differ`),
      below.errors.join(' '));
    const allowed = forSlot(slots[i], skyline(size, baseInk + limit), {}, { existing: [base] });
    assert.ok(allowed.ok, allowed.errors.join(' '));
  }
});

test('enough distinct patterns on one axis cannot compensate for repetition on the other', () => {
  const rows = ['##########', ...Array(4).fill('#####.....'), ...Array(5).fill('.....#####')];
  const transposed = rows.map((_, c) => rows.map(row => row[c]).join(''));
  assert.match(forSlot('n004', rows).errors[0], /3 distinct row patterns and 2 distinct column patterns/);
  assert.match(forSlot('n004', transposed).errors[0], /2 distinct row patterns and 3 distinct column patterns/);
});

test('each tier accepts its minimum distinct pattern count and rejects one fewer', () => {
  for (const [i, [size, minimum]] of [[10, 3], [15, 4], [20, 5]].entries()) {
    const grid = (patterns) => {
      const heights = [size, ...Array.from({ length: size - 1 }, (_, c) => Math.floor(size / 3) + c % (patterns - 1))];
      return Array.from({ length: size }, (_, r) => heights.map(h => h > r ? '#' : '.').join(''));
    };
    const below = forSlot(slots[i], grid(minimum - 1), {}, { existing: [] });
    assert.match(below.errors[0], new RegExp(`too simple: .* use at least ${minimum} of each`));
    const allowed = forSlot(slots[i], grid(minimum), {}, { existing: [] });
    assert.ok(allowed.ok, allowed.errors.join(' '));
  }
});
