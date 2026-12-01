import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveClues, countSolutions } from '../tools/desk-check/lib/nonogram-solver.mjs';

const runs = (line) => Array.from(line.matchAll(/#+/g), (match) => match[0].length);
function oracleClues(rows) {
  const columns = [...rows[0]].map((_, c) => rows.map((row) => row[c]).join(''));
  return { rows: rows.map(runs), columns: columns.map(runs) };
}

function bitmap(number, height, width) {
  return Array.from({ length: height }, (_, r) =>
    Array.from({ length: width }, (_, c) => (number >> (r * width + c)) & 1 ? '#' : '.').join(''));
}

test('all 4,096 small pictures agree with brute-force enumeration of complete grids', () => {
  const groups = new Map();
  for (let bits = 0; bits < 4096; bits++) {
    const rows = bitmap(bits, 3, 4);
    const expected = oracleClues(rows);
    assert.deepEqual(deriveClues(rows), expected, rows.join('/'));
    const key = JSON.stringify(expected);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  let ambiguous = 0;
  let unique = 0;
  let branchUnique = 0;
  for (const [key, count] of groups) {
    const result = countSolutions(JSON.parse(key));
    assert.equal(result.solutions, Math.min(count, 2), key);
    if (count > 1) ambiguous++;
    else {
      unique++;
      if (!result.lineLogic) branchUnique++;
    }
  }
  assert.ok(groups.size > 300);
  assert.ok(ambiguous > 0 && unique > 0 && branchUnique > 0, 'exercise ambiguity and uniqueness after branching');
});

test('contradictory clues have zero solutions and an interrupted proof has no verdict', () => {
  assert.equal(countSolutions({ rows: [[1], [1]], columns: [[2], [1]] }).solutions, 0);
  const ambiguous = { rows: [[1], [1]], columns: [[1], [1]] };
  const interrupted = countSolutions(ambiguous, { maxLineChecks: 4 });
  assert.equal(interrupted.solutions, null);
  assert.equal(interrupted.lineChecks, 4);
  assert.equal(countSolutions(ambiguous).solutions, 2);
});

test('maximum-width automata handle runs and separators through the last bit', () => {
  const full = ['#'.repeat(20)];
  const alternating = ['#.'.repeat(10)];
  for (const rows of [full, alternating]) {
    const result = countSolutions(deriveClues(rows));
    assert.equal(result.solutions, 1);
    assert.equal(result.lineLogic, true);
  }
});

test('a partial search cannot report one solution as unique', () => {
  const clues = { rows: [[1], [1]], columns: [[1], [1]] };
  // The first completed branch fits into 12 checks. The second is still live.
  const partial = countSolutions(clues, { maxLineChecks: 12 });
  assert.deepEqual(partial, { solutions: null, lineLogic: false, lineChecks: 12 });
});
