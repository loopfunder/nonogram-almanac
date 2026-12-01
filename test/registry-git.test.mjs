import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addedBy, authorFrom, buildPicturesIndex } from '../tools/registry/build-pictures-index.mjs';

const hasGit = existsSync(new URL('../.git', import.meta.url))
  && process.env.NONOGRAM_NO_GIT !== '1'
  && spawnSync('git', ['--version']).status === 0;

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'registry-git-'));
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'pictures'), { recursive: true });
  const git = (email, name, date, ...args) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString();
  git('t@example.invalid', 't', '2026-01-01T00:00:00Z', 'init', '-q', '-b', 'main', '--template=');
  return { root, repo, git };
}

const ALICE = '11+alice@users.noreply.github.com';
const BOB = '22+bob@users.noreply.github.com';
const DESK = '363262555+loopfunder-desk[bot]@users.noreply.github.com';

test('the registry carries accepted pictures, exact stats, and history-derived authors', () => {
  const spec = { size: 10, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true, quality: { patterns: 5, splitLines: 7, clueKinds: 8, distance: 10 } };
  const rows = Array.from({ length: 10 }, (_, i) => '#'.repeat(10 - i).padEnd(10, '.'));
  const good = { id: 'n001', title: 'Sand dune', note: 'A stepped dune.', rows };
  const other = { id: 'n004', title: 'Wide bank', rows: [10, 7, 7, 6, 6, 5, 4, 4, 3, 3].map(n => '#'.repeat(n).padEnd(10, '.')) };
  const ambiguous = { ...good, id: 'n003', rows: rows.map((_, i) => (i % 2 ? '.#' : '#.').repeat(5)) };
  const { index, skipped } = buildPicturesIndex([
    { file: 'n004.json', archived: true, text: JSON.stringify(other), email: BOB, spec },
    { file: 'n001.json', archived: true, text: JSON.stringify(good), email: ALICE, spec },
    { file: 'n003.json', archived: true, text: JSON.stringify(ambiguous), email: ALICE, spec },
    { file: 'n005.json', text: '{invalid json', spec },
  ]);
  assert.equal(index.version, 1);
  assert.deepEqual(index.pictures, [
    { ...good, author: 'alice', size: 10, filled: 55, line_logic: true },
    { ...other, author: 'bob', size: 10, filled: 55, line_logic: true },
  ]);
  assert.deepEqual(skipped.map(({ file }) => file), ['n003.json', 'n005.json']);
});
 
test('authorFrom honours Builder: ~name only from the desk App', () => {
  assert.equal(authorFrom({ email: DESK, name: 'loopfunder-desk[bot]', message: 'n004 (#1)\n\nBuilder: ~carol' }), '~carol');
  assert.equal(authorFrom({ email: ALICE, name: 'Alice', message: 'n004 (#1)\n\nBuilder: ~carol' }), 'alice');
});

test('real git: a picture removed by the desk and added again is credited to the newest adder', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const { root, repo, git } = makeRepo();
  try {
    const commit = (email, name, date, msg) => (git(email, name, date, 'add', '-A'), git(email, name, date, 'commit', '-q', '-m', msg));
    writeFileSync(join(repo, 'pictures', 'n004.json'), '{"id":"n004","v":1}');
    commit(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'n004 (#1)');
    assert.equal(authorFrom(addedBy('n004.json', repo)), 'alice');

    rmSync(join(repo, 'pictures', 'n004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-03-01T00:00:00Z', 'Remove n004 (#2)');
    writeFileSync(join(repo, 'pictures', 'n004.json'), '{"id":"n004","v":2}');
    // Credit follows history, not dates: a re-adding commit with an earlier date is still the newest addition.
    commit(BOB, 'Bob', '2026-01-15T00:00:00Z', 'n004 (#3)');
    assert.equal(authorFrom(addedBy('n004.json', repo)), 'bob');

    rmSync(join(repo, 'pictures', 'n004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-04-01T00:00:00Z', 'Remove n004 (#4)');
    writeFileSync(join(repo, 'pictures', 'n004.json'), '{"id":"n004","v":3}');
    commit(DESK, 'loopfunder-desk[bot]', '2026-05-01T00:00:00Z', 'n004 (#5)\n\nBuilder: ~carol');
    assert.equal(authorFrom(addedBy('n004.json', repo)), '~carol');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: a picture never removed keeps its only adder, and a missing file gives no author', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const { root, repo, git } = makeRepo();
  try {
    writeFileSync(join(repo, 'pictures', 'n004.json'), '{}');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'add', '-A');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'commit', '-q', '-m', 'n004 (#1)');
    writeFileSync(join(repo, 'pictures', 'n004.json'), '{"edited":true}');
    git(BOB, 'Bob', '2026-03-01T00:00:00Z', 'commit', '-q', '-am', 'edit n004');
    assert.equal(authorFrom(addedBy('n004.json', repo)), 'alice', 'an edit is not an addition');
    assert.deepEqual(addedBy('n099.json', repo), {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('local seeds have a byline, while a hosted entry with missing history has unknown credit', () => {
  const file = 'n001.json';
  const rows = [10, 5, 5, 5, 5, 3, 3, 3, 3, 3].map(n => '#'.repeat(n).padEnd(10, '.'));
  const text = JSON.stringify({ id: 'n001', title: 'Dune', rows });
  const spec = { size: 10, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true, quality: { patterns: 5, splitLines: 7, clueKinds: 8, distance: 10 } };
  const local = buildPicturesIndex([{ file, text, archived: true, spec, seedPreview: true }]);
  const hosted = buildPicturesIndex([{ file, text, archived: true, spec }]);
  assert.equal(local.index.pictures[0].author, 'Loopfunder');
  assert.equal(hosted.index.pictures[0].author, 'unknown');
});
