import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as viewer from '../src/main.js';

const id = 'n004', brief = { item_id: id }, picture = { id, rows: ['#'], author: 'msanchezgrice' };
const open = { pictures: [], openSlots: [brief] }, placed = { pictures: [picture], openSlots: [] };
// Public n004 sequence and timestamps from the project's activity and timeline GETs.
const history = [
  { item_id: id, title: 'Harbour buoy', handle: '~pilot-builder', accepted_at: '2026-12-01T17:56:35.397+00:00', removed_at: '2026-12-01T18:02:57.490107+00:00' },
  { item_id: id, title: 'Harbour buoy', handle: 'msanchezgrice', accepted_at: '2026-12-01T21:13:43.482+00:00', removed_at: null },
];
const events = [
  [57, 'accepted', history[0].accepted_at, history[0].handle],
  [79, 'removed', history[0].removed_at, history[0].handle],
  [245, 'claimed', '2026-12-01T21:11:22.856744+00:00', history[1].handle],
  [250, 'submitted', '2026-12-01T21:13:03.885358+00:00', history[1].handle],
  [254, 'accepted', history[1].accepted_at, history[1].handle],
].map(([seq, kind, at, handle]) => ({ seq, kind, at, handle, item_id: id, title: 'Harbour buoy' }));
function page(event, state) {
  const live = state ? [{ item_id: id, title: event.title, state, handle: event.handle, since: event.at }] : [];
  return { now: event.at, cursor: String(event.seq), live, events: [event] };
}
function book() {
  assert.equal(typeof viewer.LiveBook, 'function', 'book applies activity to actual plate availability');
  return new viewer.LiveBook(open);
}

test('claimed and checked plates wait for a published picture, then leave on withdrawal', () => {
  const world = book();
  for (const state of ['claimed', 'submitted', 'checked', 'agreeing']) {
    world.activity(page(events[state === 'claimed' ? 2 : 3], state));
    assert.equal(world.marker(id).state, state);
  }
  world.activity(page(events[4]));
  assert.equal(world.marker(id).state, 'accepted');
  assert.deepEqual(world.pictures, []);
  world.publish(placed);
  assert.deepEqual(world.pictures, [picture]);
  assert.equal(world.credit(picture), 'msanchezgrice');
  world.activity(page({ ...events[1], seq: 260 }));
  assert.deepEqual(world.pictures, []);
  world.publish(placed);
  assert.deepEqual(world.pictures, []);
  world.publish(open);
  assert.equal(world.marker(id), undefined);
});

test('released and rejected plates reopen, and offline updates follow the published book', () => {
  const world = book();
  for (const kind of ['released','rejected']) {
    world.activity(page(events[2], 'claimed'));
    world.activity(page({ ...events[3], kind }));
    assert.equal(world.marker(id), undefined);
  }
  world.activity(page(events[3], 'submitted'));
  world.offline();
  assert.equal(world.marker(id), undefined);
  world.publish(placed);
  world.publish({ pictures: [], fallback: true });
  assert.deepEqual(world.pictures, [picture]);
  assert.ok(world.arrived.has(id));
  world.publish(open);
  assert.deepEqual(world.pictures, []);
});

test('replay leaves removed occupants out, places the refill as a normal arrival and ends at the published edition', () => {
  assert.equal(typeof viewer.planReplay, 'function', 'replay projects the published book');
  const seed = { ...picture, id: 'n001' };
  const plan = viewer.planReplay([seed, picture], [...history].reverse());
  assert.deepEqual(plan.frame(0).pictures, []);
  assert.deepEqual(plan.frame(1).pictures, [seed]);
  assert.deepEqual(plan.frame(1).outlines, [], 'the removed occupant never appears');
  assert.deepEqual(plan.frame(2).pictures, [seed, picture]);
  assert.equal(plan.steps.length, 2);
  assert.ok(plan.steps.every(step => !step.remove && step.row.handle !== '~pilot-builder'));
  assert.equal(plan.duration, 500);
  assert.deepEqual(viewer.planReplay([seed], history).frame(4).pictures, [seed]);
});

test('a withdrawal and replacement between polls cannot give new credit to the withdrawn bitmap', () => {
  const world = book();
  world.publish(placed);
  world.activity(page(events[0]));
  world.activity({ ...page(events[4]), events: [events[1], events[4]] });
  assert.deepEqual(world.pictures, []);
  assert.equal(world.marker(id).state, 'accepted');
  world.publish(placed);
  assert.deepEqual(world.pictures, []);
  const newPicture = { ...picture, rows: ['.'] };
  world.publish({ pictures: [newPicture], openSlots: [] });
  assert.deepEqual(world.pictures, [newPicture]);
});

test('a cold activity read with two historical occupants keeps the matching published replacement', () => {
  const world = new viewer.LiveBook(placed);
  world.activity({ ...page(events[4]), events });
  assert.deepEqual(world.pictures, [picture]);
});

test('an unpublished timeline occupant gets an outline before reconciliation with Pages', () => {
  const plan = viewer.planReplay([], history);
  assert.equal(plan.frame(1).outlines[0]?.handle, 'msanchezgrice');
  assert.deepEqual(plan.frame(plan.steps.length), { pictures: [], outlines: [] });
});

test('hidden and replay modes cancel both pollers and ignore late data, while desk errors back off independently', async () => {
  const { watchBook } = await import('../src/live-book.js');
  const world = book(), jobs = new Map();
  let pending, mode = 'error', reads = 0, renders = 0;
  const enable = watchBook(world, async () => { reads++; return placed; }, () => renders++, {
    schedule(fn, delay) { jobs.set(fn, delay); return fn; },
    cancel: fn => jobs.delete(fn),
    async read(action) {
      if (action === 'board') return null;
      if (mode === 'error') throw Error('Offline');
      return new Promise(resolve => { pending = resolve; });
    },
  });
  async function run(delay) {
    const task = [...jobs].find(([, ms]) => ms === delay)?.[0];
    assert.ok(task, 'scheduled in ' + delay);
    jobs.delete(task);
    task();
    await new Promise(resolve => setImmediate(resolve));
  }
  enable(true);
  await run(0);
  assert.deepEqual([...jobs.values()].sort(), [15000, 30000]);
  await run(15000);
  assert.equal(reads, 1);
  assert.equal(world.pictures[0], picture);
  mode = 'delayed';
  await run(30000);
  enable(false);
  const count = renders;
  pending(page(events[2], 'claimed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(renders, count);
  assert.equal(world.cursor, '');
  assert.equal(jobs.size, 0);
  enable(true);
  assert.deepEqual([...jobs.values()], [0, 0]);
  enable(false);
});

test('presence bounds peer markers and ignores stale joins and a missing optional module', async () => {
  const { presenceController, visitors } = await import('../src/book-presence.js');
  const peer = { key: 'peer', slot: id, x: 700, y: -20, handle: '<b>visitor</b>' };
  const snapshot = visitors({ enabled: true, selfKey: 'self', count: 103,
    visitors: [{ ...peer, key: 'self' }, { ...peer, x: NaN }, ...Array(100).fill(peer)] });
  assert.equal(snapshot.peers.length, 50);
  assert.equal(snapshot.count, 103);
  assert.deepEqual(snapshot.peers[0], { slot: id, x: .999, y: 0, name: 'a visitor' });
  assert.equal(visitors({ enabled: false }), null);
  let ready, notify, leaves = 0;
  const emitted = [];
  const channel = presenceController(state => emitted.push(state), async () => ({
    join(project, opts) {
      assert.equal(project, 'nonogram-almanac');
      notify = opts.onChange;
      return new Promise(resolve => { ready = resolve; });
    },
    leave() { leaves++; },
  }));
  const joining = channel.enable(true);
  await new Promise(resolve => setImmediate(resolve));
  const closed = channel.enable(false);
  ready({ active: true });
  await Promise.all([joining, closed]);
  notify({ enabled: true, count: 1, visitors: [peer] });
  assert.ok(leaves > 0);
  assert.ok(emitted.every(state => state === null));
  const missing = presenceController(() => {}, async () => { throw Error('Module unavailable'); });
  await missing.enable(true);
  await missing.enable(false);
});

test('a plate already built on first load can reopen with its true brief before the next Pages build', async () => {
  const world = new viewer.LiveBook(placed);
  const { watchBook } = await import('../src/live-book.js');
  const { readFile } = await import('node:fs/promises');
  const publicItem = JSON.parse(await readFile(new URL('../desk/items/n004.json', import.meta.url)));
  let poll;
  const enable = watchBook(world, async () => placed, () => {}, {
    schedule(fn, delay) { if (!delay) poll = fn; return fn; }, cancel() {},
    async read(action) {
      if (action === 'activity') return page(events[1]);
      assert.equal(action, 'board');
      return { project: { slug: 'nonogram-almanac', state: 'open' }, items: [
        { item_id: id, title: publicItem.title, detail: publicItem.detail, state: 'open' }
      ] };
    },
  });
  enable(true);
  poll();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(world.slots[0]?.detail.effort.minutes, 8);
  assert.equal(world.slots[0].detail.tier, 'starter');
  assert.equal(world.marker(id), undefined);
  enable(false);
});

test('capacity IDs participate in activity and replay while the reserved gap stays closed', () => {
  const world = new viewer.LiveBook({pictures: [], openSlots: []});
  const live = ['n034', 'n299', 'n300'].map(item_id => ({item_id, state: 'claimed', handle: '~reader'}));
  world.activity({live, events: [], cursor: '1'});
  assert.equal(world.marker('n299')?.state, 'claimed');
  assert.equal(world.marker('n034'), undefined);
  assert.equal(world.marker('n300'), undefined);
  const timeline = live.map(row => ({...row, accepted_at:'2026-12-01T12:00:00Z', removed_at:null}));
  const plan = viewer.planReplay([], timeline);
  assert.deepEqual(plan.frame(1).outlines.map(row => row.item_id), ['n299']);
});

test('only a matching open desk row makes a source brief claimable', () => {
  const world = book();
  const row = {item_id:id, slot_path:'pictures/n004.json', state:'open'};
  const board = items => ({project:{slug:'nonogram-almanac',state:'open'}, items});
  assert.equal(world.availability(id).state, 'unknown');
  world.addBoardBriefs(board([]));
  assert.equal(world.availability(id).state, 'unlisted');
  world.addBoardBriefs(board([row]));
  assert.equal(world.availability(id).state, 'open');
  world.addBoardBriefs(board([{...row,state:'taken'}]));
  assert.equal(world.availability(id).state, 'claimed');
  world.addBoardBriefs(board([{...row,slot_path:'pictures/n005.json'}]));
  assert.notEqual(world.availability(id).state, 'open');
  world.addBoardBriefs(board([row]));
  world.activity(page(events[2], 'claimed'));
  assert.equal(world.availability(id).state, 'claimed');
  world.offline();
  assert.equal(world.availability(id).state, 'unknown');
});

test('suspending desk reads immediately withdraws rendered claim availability', async () => {
  const { watchBook } = await import('../src/live-book.js');
  const world = book();
  world.addBoardBriefs({ project: { slug: 'nonogram-almanac', state: 'open' },
    items: [{ item_id: id, slot_path: 'pictures/n004.json', state: 'open' }] });
  let visible = world.availability(id).state;
  const watch = watchBook(world, async () => placed, () => { visible = world.availability(id).state; });
  assert.equal(visible, 'open');
  watch(true);
  watch(false);
  assert.equal(visible, 'unknown');
});

test('the count line separates founding and contributors\' pictures and takes open and ticket numbers from the desk', async () => {
  const { countLine } = await import('../src/live-book.js');
  const ids = ['n001', 'n002', 'n003', 'n004', 'n015'];
  const pictures = ids.map(pid => ({ id: pid, rows: ['#'] }));
  const board = (items, counters) => ({ project: { slug: 'nonogram-almanac', state: 'open' }, items, counters });
  const rows = ['n004', 'n015', 'n016'].map((item_id, i) => ({ item_id, slot_path: 'pictures/' + item_id + '.json', state: i < 2 ? 'merged' : 'open' }));
  const world = new viewer.LiveBook({ pictures, openSlots: [] });
  assert.equal(countLine(world.pictures, world.boardRows, world.counters), '5 pictures built · 3 founding');
  world.addBoardBriefs(board(rows, { open: 1, merged: 2, taken: 0 }));
  assert.equal(countLine(world.pictures, world.boardRows, world.counters),
    '5 pictures built: 3 founding, 2 by contributors · 1 open of 3 plates on the desk');
  world.addBoardBriefs(board([...rows, { item_id: 'n017', slot_path: 'pictures/n017.json', state: 'merged' }], { open: 1, merged: 3 }));
  assert.match(countLine(world.pictures, world.boardRows, world.counters), /^6 pictures built: 3 founding, 3 by contributors · 1 open of 4 plates/,
    'a merged ticket counts before its picture is published; no local total is used');
  world.offline();
  assert.equal(countLine(world.pictures, world.boardRows, world.counters), '5 pictures built · 3 founding', 'no stale open or ticket numbers');
});

test('removal events stay out of the public feed', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /'Removed'/);
  assert.match(source, /event\.kind === 'removed' \|\|/);
});
