import assert from 'node:assert/strict';
import { test } from 'node:test';
import { puzzleClues, setMark, matchesClues, navigateCell, describePicture } from '../src/engine.js';
import { loadBook } from '../src/main.js';

const rows = ['.#.', '###', '.#.'];
const clues = { rows: [[1], [3], [1]], columns: [[1], [3], [1]] };
const seed = { id: 'n001', title: 'First light', rows: Array(10).fill('#....#####') };

test('play derives ordered clues without exposing bitmap cells as move state', () => {
  assert.deepEqual(puzzleClues(rows), clues);
  assert.deepEqual(puzzleClues(['#..##', '..#..']), { rows: [[1, 2], [1]], columns: [[1], [], [1], [1], [1]] });
});

test('fill, mark empty and erase are reversible, and only a correct filled pattern wins', () => {
  const marks = new Uint8Array(9);
  assert.equal(setMark(marks, 0, 2), 0);
  assert.equal(marks[0], 2);
  assert.equal(setMark(marks, 0, 2), 2);
  assert.equal(marks[0], 0);
  for (const index of [1, 3, 4, 5, 7]) setMark(marks, index, 1);
  assert.equal(matchesClues(marks, clues), true, 'empty marks are optional');
  setMark(marks, 0, 1);
  assert.equal(matchesClues(marks, clues), false);
  setMark(marks, 0, 0);
  setMark(marks, 7, 2);
  assert.equal(matchesClues(marks, clues), false);
});

test('arrow navigation stays in the row and column and the revealed text encodes pixels', () => {
  assert.equal(navigateCell(2, 3, 'ArrowRight'), 2);
  assert.equal(navigateCell(0, 3, 'ArrowUp'), 0);
  assert.equal(navigateCell(1, 3, 'ArrowDown'), 4);
  assert.equal(navigateCell(4, 3, 'ArrowLeft'), 3);
  assert.equal(navigateCell(4, 3, 'Tab'), null);
  assert.match(describePicture(rows), /Row 2, filled columns 1 to 3/);
});

test('the book uses generated contributions and their authors, requesting only relative URLs', async () => {
  const calls = [];
  const picture = { ...seed, author: '~maker', size: 10, filled: 60, line_logic: false };
  const book = await loadBook(async (url) => {
    calls.push(url);
    return { ok: true, json: async () => ({ version: 1, pictures: [picture] }) };
  });
  assert.deepEqual(calls, ['./pictures/index.json']);
  assert.deepEqual(book, { pictures: [picture], openSlots: [], fallback: false });
});

test('without a registry, the page can play seed files through relative paths', async () => {
  const calls = [];
  const book = await loadBook(async (url) => {
    calls.push(url);
    if (url === './pictures/n001.json') return { ok: true, json: async () => seed };
    return { ok: false };
  });
  assert.deepEqual(calls.sort(), ['./pictures/index.json', './pictures/n001.json', './pictures/n002.json', './pictures/n003.json']);
  assert.equal(book.fallback, true);
  assert.equal(book.pictures[0].id, 'n001');
  assert.equal(book.pictures[0].size, 10);
  assert.equal(book.pictures[0].filled, 60);
});
