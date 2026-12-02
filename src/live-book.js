export const project = 'nonogram-almanac';
export const validId = id => typeof id === 'string' && /^n(?:00[1-9]|0[12][0-9]|03[0-3]|[12][0-9]{2})$/.test(id);
export const handle = name => typeof name === 'string' && /^~?[a-z0-9][a-z0-9-]{0,38}$/i.test(name) && name !== 'unknown' ? name : '';
const states = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
const boardStates = new Map([
  ['open', 'open'], ['taken', 'claimed'], ['submitted', 'submitted'],
  ['review', 'checked'], ['merged', 'accepted'],
]);
const availabilityLabels = new Map([
  ['open', 'Open on the desk'], ['unlisted', 'Preview · not listed on the desk'],
  ['unknown', 'Desk availability unconfirmed'], ['unavailable', 'Unavailable on the desk'],
]);
const identity = picture => picture && JSON.stringify([picture.author, picture.rows]);

export function markerText(row) {
  if (!row) return availabilityLabels.get('unknown');
  if (availabilityLabels.has(row.state)) return availabilityLabels.get(row.state);
  if (row.state === 'accepted') return 'Accepted · awaiting publication';
  const who = handle(row.handle);
  if (row.state === 'claimed') return who ? 'Claimed by ' + who : 'Claimed';
  return who ? 'Being checked · ' + who : 'Being checked';
}

export class LiveBook {
  live = new Map();
  accepted = new Map();
  removed = new Map();
  reopened = new Map();
  lastPublished = new Map();
  briefs = new Map();
  boardRows = null;
  counters = null;
  arrived = new Map();
  cursor = '';
  seq = -1;

  constructor(edition) { this.publish(edition); }

  publish(edition, now = Date.now()) {
    // A failed refresh may recover only the three starter files.
    if (edition.fallback && this.edition && (!this.edition.fallback || !edition.pictures.length)) return;
    const previous = new Map(this.edition?.pictures.map(p => [p.id, p]));
    for (const brief of edition.openSlots ?? []) this.briefs.set(brief.item_id, brief);
    const present = new Map(edition.pictures.map(p => [p.id, p]));
    for (const id of previous.keys()) {
      if (!present.has(id)) {
        this.arrived.delete(id);
        if (!this.removed.has(id)) {
          this.accepted.delete(id);
          this.reopened.set(id, { title: previous.get(id).title, kind: 'removed', at: new Date(now).toISOString() });
        }
      }
    }
    for (const [id, old] of this.removed) {
      if (!present.has(id) || (this.accepted.has(id) && identity(present.get(id)) !== old))
        this.removed.delete(id);
    }
    for (const [id, picture] of present) {
      if (this.edition && identity(previous.get(id)) !== identity(picture)) {
        this.arrived.set(id, now);
        this.reopened.delete(id);
      }
    }
    this.edition = edition;
  }

  get pictures() { return this.edition.pictures.filter(p => !this.removed.has(p.id)); }

  get slots() {
    const occupied = new Set(this.pictures.map(p => p.id));
    return [...this.briefs.values()].filter(item => !occupied.has(item.item_id))
      .sort((a, b) => a.item_id.localeCompare(b.item_id));
  }

  activity(page) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.live) || !Array.isArray(page.events))
      throw Error('Activity unavailable');
    this.live = new Map(page.live.filter(r => validId(r?.item_id) && states.has(r.state)).map(r => [r.item_id, r]));
    const first = !this.cursor;
    const withdrawn = new Set();
    const terminal = new Map();
    for (const e of page.events) {
      if (!Number.isSafeInteger(e?.seq) || e.seq <= this.seq || !validId(e.item_id)) continue;
      this.seq = e.seq;
      if (e.kind === 'removed') withdrawn.add(e.item_id);
      if (e.kind === 'accepted' || e.kind === 'removed') terminal.set(e.item_id, e);
      if (['removed', 'released', 'rejected'].includes(e.kind)) this.reopened.set(e.item_id, e);
      else this.reopened.delete(e.item_id);
    }
    for (const [id, e] of terminal) {
      if (e.kind === 'removed') {
        const old = this.edition.pictures.find(p => p.id === id);
        if (old) this.removed.set(id, identity(old));
        this.accepted.delete(id);
        this.arrived.delete(id);
      } else {
        const picture = this.edition.pictures.find(p => p.id === id);
        if (withdrawn.has(id) && picture) {
          const sameEdition = !first && identity(picture) === this.lastPublished.get(id);
          const wrongAuthor = handle(picture.author) && handle(e.handle) && picture.author !== e.handle;
          if (sameEdition || wrongAuthor) this.removed.set(id, identity(picture));
        }
        this.accepted.set(id, e);
        if (!first && this.pictures.some(p => p.id === id)) this.arrived.set(id, Date.now());
      }
    }
    this.lastPublished = new Map(this.edition.pictures.map(p => [p.id, identity(p)]));
    this.cursor = page.cursor;
  }

  missingBriefs() {
    const built = new Set(this.pictures.map(p => p.id));
    const ids = new Set([...this.live.keys(), ...this.accepted.keys(), ...this.reopened.keys()]);
    return [...ids].filter(id => Number(id.slice(1)) > 3 && !this.briefs.has(id) && !built.has(id));
  }

  addBoardBriefs(board) {
    this.boardRows = null;
    this.counters = null;
    if (board?.project?.slug !== project || typeof board.project.state !== 'string'
      || !Array.isArray(board.items) || board.truncated) return;
    const { open, merged } = board.counters ?? {};
    if (Number.isInteger(open) && Number.isInteger(merged) && open >= 0 && merged >= 0)
      this.counters = { open, merged, tickets: board.items.length };
    const rows = new Map();
    for (const item of board.items) {
      const id = item?.item_id;
      if (!validId(id)) continue;
      const state = board.project.state === 'open' && item.slot_path === 'pictures/' + id + '.json'
        && !rows.has(id) ? boardStates.get(item.state) : null;
      rows.set(id, { state: state || 'unavailable' });
    }
    this.boardRows = rows;
    const missing = new Set(this.missingBriefs());
    for (const item of board.items) {
      const id = item?.item_id, detail = item?.detail;
      if (!missing.has(id) || typeof item.title !== 'string' || !detail ||
        !['starter', 'standard', 'showcase'].includes(detail.tier) ||
        !Number.isInteger(detail.effort?.minutes) || detail.effort.minutes <= 0 ||
        typeof detail.effort.why !== 'string' || typeof detail.summary !== 'string' ||
        !Array.isArray(detail.needs) || !detail.needs.every(line => typeof line === 'string')) continue;
      const size = this.edition.pictures.find(p => p.id === id)?.size;
      this.briefs.set(id, { item_id: id, title: item.title, spec: { size },
        detail: { ...detail, preview: 'thumbs/slot-' + id + '.svg' } });
    }
  }

  marker(id) {
    if (this.pictures.some(p => p.id === id)) return;
    return this.live.get(id) ?? (this.accepted.has(id) ? { ...this.accepted.get(id), state: 'accepted' } : undefined);
  }

  availability(id) {
    return this.marker(id) ?? this.boardRows?.get(id)
      ?? { state: this.boardRows ? 'unlisted' : 'unknown' };
  }

  credit(picture) { return handle(this.accepted.get(picture.id)?.handle) || handle(picture.author); }
  offline() { this.live.clear(); this.boardRows = null; this.counters = null; }
}

// One honest line: founding plates are pictures that are not desk tickets; contributors' pictures and
// the open/ticket numbers come only from the desk's public board read, never from a local total.
export function countLine(pictures, board, counters) {
  const founding = pictures.filter(p => board ? !board.has(p.id) : Number(p.id.slice(1)) <= 3).length;
  const plural = n => n === 1 ? ' picture' : ' pictures';
  if (!board || !counters) return pictures.length + plural(pictures.length) + ' built · ' + founding + ' founding';
  const built = founding + counters.merged;
  return built + plural(built) + ' built: ' + founding + ' founding, ' + counters.merged + ' by contributors · '
    + counters.open + ' open of ' + counters.tickets + (counters.tickets === 1 ? ' plate' : ' plates') + ' on the desk';
}

export async function deskRead(action, cursor, signal) {
  const query = new URLSearchParams({ action, project });
  if (cursor) query.set('since', cursor);
  const response = await fetch('https://loopfunder.com/api/desk?' + query, { credentials: 'omit', cache: 'no-cache', signal });
  if (!response.ok) throw Error('Desk unavailable');
  return response.json();
}

// Independent clocks let local editions arrive even when the desk is slow or offline.
export function watchBook(world, readBook, render, { read = deskRead, schedule = setTimeout, cancel = clearTimeout } = {}) {
  let session;
  const timers = new Set();
  function startLane(current, work, initialDelay, backoff) {
    let delay = 15000;
    async function tick() {
      try {
        const signal = AbortSignal.any([current.signal, AbortSignal.timeout(8000)]);
        await work(signal, current);
        delay = 15000;
      } catch {
        if (!current.signal.aborted && backoff) {
          world.offline();
          delay = Math.min(240000, delay * 2);
        }
      }
      if (current.signal.aborted) return;
      render();
      later(delay);
    }
    function later(ms) {
      const timer = schedule(() => { timers.delete(timer); void tick(); }, ms);
      timers.add(timer);
    }
    later(initialDelay);
  }
  let started = false;
  return enabled => {
    if (Boolean(session) === enabled) return;
    if (!enabled) {
      session.abort();
      session = null;
      for (const timer of timers) cancel(timer);
      timers.clear();
      if (world.boardRows) {
        world.boardRows = null;
        render();
      }
      return;
    }
    session = new AbortController();
    startLane(session, async (signal, current) => {
      const [activity, board] = await Promise.allSettled([
        read('activity', world.cursor, signal), read('board', '', signal),
      ]);
      if (current.signal.aborted) return;
      if (activity.status === 'rejected') throw activity.reason;
      world.activity(activity.value);
      world.addBoardBriefs(board.value);
    }, 0, true);
    startLane(session, async (signal, current) => {
      const edition = await readBook(signal);
      if (!current.signal.aborted) world.publish(edition);
    }, started ? 0 : 15000, false);
    started = true;
  };
}
