// End-to-end gate runs against real git repositories built in a temp folder,
// the way CI uses it: a merge commit whose first parent is base, a name-status
// listing written to a file, and the gate CLI reading the repository as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'gate.mjs');
const NONOGRAM = join(dirname(fileURLToPath(import.meta.url)), '..', 'nonogram.mjs');
const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'final.mjs');

const hasGit = existsSync(new URL('../../../.git', import.meta.url))
  && process.env.NONOGRAM_NO_GIT !== '1'
  && spawnSync('git', ['--version']).status === 0;

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [{ pattern: '^pictures/(?<item>n[0-9]{3})\\.json$', item_id: '{item}', max_bytes: 4096 }],
  protected: ['tools/**', '.github/**', 'desk/**', 'package.json'],
};

const BASE_PICTURE = {
  id: 'n001',
  title: 'Base picture',
  rows: ['##########', ...Array(9).fill('###.......')],
};

const GOOD_PICTURE = {
  id: 'n002',
  title: 'Test picture',
  rows: JSON.parse(readFileSync(new URL('../../../pictures/n001.json', import.meta.url))).rows,
};

const N002_ITEM = {
  item_id: 'n002',
  slot_path: 'pictures/n002.json',
  spec: { size: 10, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true, quality: { patterns: 5, splitLines: 6, clueKinds: 8, distance: 10 } },
};

function makeRepo(prChange, proj = project) {
  const root = mkdtempSync(join(tmpdir(), 'desk-gate-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  git('init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(repo, 'pictures'));
  writeFileSync(join(repo, 'pictures', 'n001.json'), JSON.stringify(BASE_PICTURE));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'pr');
  prChange(repo, git);
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('checkout', '-q', '--detach', 'main');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  const scratch = join(root, 'scratch');
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'name-status.z'), execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', 'HEAD^1', 'HEAD'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  writeFileSync(join(root, 'project.json'), JSON.stringify(proj));
  return { root, repo, scratch };
}

function runGate({ root, repo, scratch }, title, facts = {}) {
  const r = spawnSync(process.execPath, [GATE, '--repo', join(repo, '.git'), '--name-status', join(scratch, 'name-status.z'), '--project', join(root, 'project.json'), '--out', scratch], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), ...(title === undefined ? {} : { PR_TITLE: title }), ...facts },
    encoding: 'utf8',
  });
  return r;
}

// The two steps after the gate, as the workflow runs them: the picture step only
// when the gate passed, the verdict step always.
function runRest({ root, scratch }, gateStatus, { existing, specs } = {}) {
  const opts = { env: { PATH: process.env.PATH }, encoding: 'utf8' };
  const basePictures = join(root, 'base-pictures');
  const baseSpecs = join(root, 'base-specs');
  mkdirSync(basePictures, { recursive: true });
  mkdirSync(baseSpecs, { recursive: true });
  for (const [name, text] of Object.entries(existing ?? { 'n001.json': JSON.stringify(BASE_PICTURE) })) {
    writeFileSync(join(basePictures, name), text);
  }
  for (const [name, text] of Object.entries(specs ?? { 'n002.json': JSON.stringify(N002_ITEM) })) {
    writeFileSync(join(baseSpecs, name), text);
  }
  writeFileSync(join(baseSpecs, 'n001.json'), JSON.stringify({ ...N002_ITEM, item_id: 'n001', slot_path: 'pictures/n001.json' }));
  const picture =
    gateStatus === 0
      ? spawnSync(process.execPath, [NONOGRAM, '--gate', join(scratch, 'gate.json'), '--existing', basePictures, '--specs', baseSpecs, '--out', scratch], opts)
      : null;
  const final = spawnSync(process.execPath, [FINAL, '--out', scratch, '--stage', 'nonogram'], opts);
  return { picture, final };
}

test('real git: a single added picture passes gate and is extracted as data', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'pictures', 'n002.json'), '{"id":"n002"}'));
  try {
    const r = runGate(ctx, 'n002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: pictures\/n002\.json -> n002/m);
    assert.equal(readFileSync(join(ctx.scratch, 'submission.json'), 'utf8'), '{"id":"n002"}');
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.item_id, 'n002');
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a symlink in the slot is rejected', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo((repo) => symlinkSync('/etc/passwd', join(repo, 'pictures', 'n002.json')));
  try {
    const r = runGate(ctx, 'n002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*regular file/m);
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.equal(v.accepted, false);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: modifying an existing picture is rejected', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'pictures', 'n001.json'), '{"id":"n001","x":1}'));
  try {
    const r = runGate(ctx, 'n001');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*must be added/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a file name with a command substitution is rejected and nothing runs', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'pictures', '$(touch PWNED).json'), '{}'));
  try {
    const r = runGate(ctx, 'n002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*path/m);
    assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
    assert.equal(existsSync(join(ctx.scratch, 'PWNED')), false);
    assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: two files are rejected', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo((repo) => {
    writeFileSync(join(repo, 'pictures', 'n002.json'), '{}');
    writeFileSync(join(repo, 'package.json'), '{}');
  });
  try {
    const r = runGate(ctx, 'n002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*exactly one file/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('gate CLI fails closed when the title is missing', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'pictures', 'n002.json'), '{}'));
  try {
    const r = runGate(ctx, undefined);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: /m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

// Removals by the desk.
const DESK_BOT_ID = '363262555';
const withBot = { ...project, desk_bot_id: Number(DESK_BOT_ID) };
const deskEnv = () => ({ PR_AUTHOR_ID: DESK_BOT_ID, PR_HEAD_REPO: 'loopfunder/nonogram-almanac', PR_BASE_REPO: 'loopfunder/nonogram-almanac', PR_HEAD_REF: 'desk/remove-n001-0a1b2c3d' });
const removeN001 = (repo) => rmSync(join(repo, 'pictures', 'n001.json'));

test('real git: a removal by the desk is accepted end to end (gate, picture step, verdict)', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const ctx = makeRepo(removeN001, withBot);
  try {
    const r = runGate(ctx, 'remove n001', deskEnv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: removal of pictures\/n001\.json -> n001$/m);
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.kind, 'remove');
    assert.equal(gate.path, 'pictures/n001.json');
    assert.equal(gate.item_id, 'n001');
    assert.equal(gate.file, undefined, 'nothing is extracted for a removal');
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const { picture, final } = runRest(ctx, r.status);
    assert.equal(picture.status, 0, picture.stdout + picture.stderr);
    assert.match(picture.stdout, /^ACCEPTED: removal of pictures\/n001\.json by the desk$/m);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.deepEqual([v.stage, v.accepted, v.kind], ['nonogram', true, 'remove']);
    assert.equal(final.status, 0, final.stdout + final.stderr);
    assert.match(final.stdout, /^ACCEPTED: n001$/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a removal fails the check when any one condition fails', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const cases = [
    ['wrong author id', withBot, { PR_AUTHOR_ID: '1' }, /author/],
    ['missing desk_bot_id', project, {}, /desk_bot_id/],
    ['a fork as head', withBot, { PR_HEAD_REPO: 'mallory/nonogram-almanac' }, /head repository/],
    ['a branch not starting with desk/remove-', withBot, { PR_HEAD_REF: 'remove-n001' }, /branch/],
    ['facts missing from env', withBot, { PR_AUTHOR_ID: undefined, PR_HEAD_REPO: undefined, PR_BASE_REPO: undefined, PR_HEAD_REF: undefined }, /author/],
    ['a malformed author id', withBot, { PR_AUTHOR_ID: `${DESK_BOT_ID}\n::error::forged` }, /author/],
    ['a malformed branch', withBot, { PR_HEAD_REF: 'desk/remove-$(touch PWNED)' }, /branch/],
  ];
  for (const [name, proj, override, reason] of cases) {
    const ctx = makeRepo(removeN001, proj);
    try {
      const env = { ...deskEnv(), ...override };
      for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
      const r = runGate(ctx, 'n001', env);
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1, name);
      assert.ok(!/^::/m.test(r.stdout), `${name}: no workflow command can be started from the output`);
      assert.equal(existsSync(join(ctx.scratch, 'gate.json')), false, name);
      assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
      assert.match(final.stdout, /^REJECTED: /m);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: two deleted files, a deleted non-slot file, and a delete plus an add are rejected', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const cases = [
    ['two deleted files', (repo) => (writeFileSync(join(repo, 'pictures', 'n002.json'), '{}'), null), (repo) => (rmSync(join(repo, 'pictures', 'n001.json')), rmSync(join(repo, 'pictures', 'n002.json'))), /exactly one file/],
    ['a deleted file outside a slot', (repo) => writeFileSync(join(repo, 'NOTES.md'), 'x'), (repo) => rmSync(join(repo, 'NOTES.md')), /not a slot/],
    ['a delete plus an add', null, (repo) => (rmSync(join(repo, 'pictures', 'n001.json')), writeFileSync(join(repo, 'pictures', 'n002.json'), '{}')), /exactly one file/],
  ];
  for (const [name, extraBase, change, reason] of cases) {
    const ctx = makeRepo((repo, git) => {
      if (extraBase) {
        extraBase(repo);
        git('add', '-A');
        git('commit', '-q', '-m', 'more base');
        git('checkout', '-q', 'main');
        git('merge', '-q', '--ff-only', 'pr');
        git('checkout', '-q', 'pr');
      }
      change(repo);
    }, withBot);
    try {
      const r = runGate(ctx, 'n001', deskEnv());
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: an ordinary added picture passes end to end (gate, picture check, final)', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const text = JSON.stringify(GOOD_PICTURE);
  for (const facts of [{}, deskEnv(), { PR_AUTHOR_ID: 'junk', PR_HEAD_REPO: 'mallory/fork', PR_BASE_REPO: '', PR_HEAD_REF: 'main' }]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'pictures', 'n002.json'), text), withBot);
    try {
      const r = runGate(ctx, 'n002', facts);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^GATE OK: pictures\/n002\.json -> n002/m);
      assert.equal(JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8')).kind, 'add');
      const rest = runRest(ctx, r.status);
      assert.equal(rest.picture.status, 0, rest.picture.stdout + rest.picture.stderr);
      assert.match(rest.picture.stdout, /^ACCEPTED: n002 \(10 x 10, 45 filled, line logic\)$/m);
      assert.equal(rest.final.status, 0, rest.final.stdout + rest.final.stderr);
      assert.match(rest.final.stdout, /^ACCEPTED: n002$/m);
      // and the title rule still applies
      const bad = runGate(ctx, 'n003', facts);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stdout, /title/);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: a mirrored copy of a merged picture passes the gate but fails the check', { skip: !hasGit && 'requires Git in a repository checkout' }, () => {
  const original = {
    id: 'n001',
    title: 'Original picture',
    rows: GOOD_PICTURE.rows,
  };
  const copy = {
    id: 'n002',
    title: 'My totally new picture',
    rows: GOOD_PICTURE.rows.map((row) => [...row].reverse().join('')),
  };
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'pictures', 'n002.json'), JSON.stringify(copy)));
  try {
    const r = runGate(ctx, 'n002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { picture, final } = runRest(ctx, r.status, { existing: { 'n001.json': JSON.stringify(original) } });
    assert.notEqual(picture.status, 0, picture.stdout);
    assert.match(picture.stdout, /^REJECTED: .*pictures\/n001\.json/m);
    assert.notEqual(final.status, 0);
    assert.match(final.stdout, /^REJECTED: .*pictures\/n001\.json/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('the picture step refuses a gate.json of an unknown kind', () => {
  const root = mkdtempSync(join(process.cwd(), '.test-desk-picture-'));
  try {
    for (const gate of [{ kind: 'weird', item_id: 'n001' }, { kind: 'remove', item_id: 'n001' }, { kind: 'remove', path: 'pictures/n001.json' }]) {
      writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
      const r = spawnSync(process.execPath, [NONOGRAM, '--gate', join(root, 'gate.json'), '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.notEqual(r.status, 0, JSON.stringify(gate));
      assert.match(r.stdout, /^REJECTED: /m);
      assert.equal(JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8')).accepted, false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
