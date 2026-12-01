import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as edition from '../src/main.js';

test('clue notes identify the richest line and describe its occupied cells', () => {
  assert.equal(edition.clueNote(['#.#', '.#.', '#.#']),
    'Row 1 has 2 runs (1, 1). Together they occupy 2 of its 3 squares.');
});

test('a single-run study uses singular language', () => {
  assert.equal(edition.clueNote(['.#.', '###', '.#.']),
    'Row 2 has 1 run (3). It occupies 3 of its 3 squares.');
});

test('an opening hint identifies an overlap shared by every placement of that run', () => {
  assert.equal(edition.openingMove(['#...', '.#..', '..#.', '...#']),
    'No run overlaps itself in every starting position. Compare intersecting clues to narrow the possibilities.');
  assert.equal(edition.openingMove(['.###.', '.....', '.#...', '.....', '.#...']),
    'Row 1 contains a run of 3. Even at its two extremes, that run covers square 3.');
});
