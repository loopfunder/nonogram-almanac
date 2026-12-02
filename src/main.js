import { puzzleClues, matchesClues, setMark, navigateCell, describePicture } from './engine.js';

import { LiveBook, countLine, markerText, validId, watchBook } from './live-book.js';
import { replayControls } from './book-replay.js';
import { mountPresence } from './book-presence.js';
export { LiveBook } from './live-book.js';
export { planReplay } from './book-replay.js';

const seedIds = ['n001', 'n002', 'n003'];
const markNames = ['unmarked', 'filled', 'crossed out'];

async function getJson(fetcher, path) {
  const response = await fetcher(path);
  if (!response.ok) throw new Error('Picture data unavailable');
  return response.json();
}

function bitmapSize(entry) {
  const size = entry?.rows?.length;
  if (typeof entry?.id !== 'string' || !validId(entry.id) || typeof entry.title !== 'string'
    || ![10, 15, 20].includes(size) || !Array.isArray(entry.rows)
    || !entry.rows.every((row) => typeof row === 'string' && row.length === size && !/[^.#]/.test(row))) {
    throw new Error('Invalid picture');
  }
  return size;
}

const countInk = (rows) => rows.join('').replaceAll('.', '').length;

export async function loadBook(fetcher = fetch) {
  try {
    const data = await getJson(fetcher, './pictures/index.json');
    if (data?.version !== 1 || !Array.isArray(data.pictures) || data.pictures.length > 233) {
      throw new Error('Invalid picture index');
    }
    const seen = new Set();
    for (const picture of data.pictures) {
      if (bitmapSize(picture) !== picture.size || countInk(picture.rows) !== picture.filled
        || typeof picture.author !== 'string' || typeof picture.line_logic !== 'boolean' || seen.has(picture.id)) {
        throw new Error('Invalid picture index entry');
      }
      seen.add(picture.id);
    }
    return { pictures: data.pictures, openSlots: data.openSlots ?? [], fallback: false };
  } catch {
    const seeds = await Promise.allSettled(seedIds.map(async (id) => {
      const entry = await getJson(fetcher, `./pictures/${id}.json`);
      const size = bitmapSize(entry);
      if (entry.id !== id) throw new Error('Wrong picture');
      return { ...entry, size, filled: countInk(entry.rows), line_logic: true, author: 'unknown' };
    }));
    return { pictures: seeds.filter((seed) => seed.status === 'fulfilled').map((seed) => seed.value), fallback: true };
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function textIfChanged(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function stats(picture) {
  return `${picture.size} × ${picture.size} · ${picture.filled} filled · ${picture.line_logic ? 'Line logic' : 'Search proof'}`;
}

function byline(picture) {
  return picture.author === 'unknown' ? 'Author unavailable' : `By ${picture.author}`;
}

export function clueNote(rows) {
  const clues = puzzleClues(rows);
  let best;
  for (const [axis, lines] of [['Row', clues.rows], ['Column', clues.columns]]) {
    for (const [index, runs] of lines.entries()) {
      const ink = runs.reduce((sum, length) => sum + length, 0);
      if (!best || runs.length > best.runs.length || (runs.length === best.runs.length && ink > best.ink)) {
        best = { axis, index, runs, ink };
      }
    }
  }
  const { axis, index, runs, ink } = best;
  const plural = runs.length !== 1;
  return `${axis} ${index + 1} has ${runs.length} run${plural ? 's' : ''} (${runs.join(', ')}). ${plural ? 'Together they occupy' : 'It occupies'} ${ink} of its ${rows.length} squares.`;
}

// A run can slide by at most the slack left after packing all runs and gaps.
export function openingMove(rows) {
  const clues = puzzleClues(rows);
  let best;
  for (const [axis, lines] of [['Row', clues.rows], ['Column', clues.columns]]) {
    for (const [index, runs] of lines.entries()) {
      const slack = rows.length - runs.reduce((a, b) => a + b, 0) - (runs.length - 1);
      let start = 1;
      for (const length of runs) {
        const forced = length - slack;
        if (forced > 0 && (!best || forced > best.forced)) {
          best = { axis, index, from: start + slack, to: start + length - 1, length, forced };
        }
        start += length + 1;
      }
    }
  }
  if (!best) return 'No run overlaps itself in every starting position. Compare intersecting clues to narrow the possibilities.';
  const { axis, index, from, to, length } = best;
  const positions = from === to ? `square ${from}` : `squares ${from} through ${to}`;
  return `${axis} ${index + 1} contains a run of ${length}. Even at its two extremes, that run covers ${positions}.`;
}

function plateImage(path, className) {
  const image = element('img', className);
  image.src = path;
  image.alt = '';
  image.loading = 'lazy';
  image.width = 160;
  image.height = 160;
  return image;
}

function appendClaim(body, id) {
  const link = element('a', 'text-link', 'Claim this spot');
  link.href = 'https://loopfunder.com/help-build/nonogram-almanac?claim=' + encodeURIComponent(id);
  body.append(element('p', 'claim-guide', 'How it works · Reserve this plate on the board and give the drawing brief to your agent.'), link);
}

function refreshSlot(card, marker) {
  const state = marker.state;
  const label = markerText(marker);
  const header = card.querySelector('.slot-header');
  if (card.dataset.state === state && header.title === label) return;
  card.dataset.state = state;
  header.title = label;
  textIfChanged(header.querySelector('.slot-marker'), label);
  const body = card.querySelector('.slot-body');
  const claim = body.querySelector('.text-link');
  if (state === 'open' && !claim) appendClaim(body, card.dataset.plate);
  if (state !== 'open' && claim) {
    if (claim === document.activeElement) header.focus({ preventScroll: true });
    claim.remove();
    body.querySelector('.claim-guide').remove();
  }
}

export function slotCard(item, marker) {
  const { detail, item_id: id, spec, title } = item;
  const card = element('li', 'slot-card');
  card.setAttribute('data-plate', id);
  card.setAttribute('data-state', marker?.state ?? 'unknown');
  const disclosure = element('details');
  const header = element('summary', 'slot-header');
  const heading = element('div');
  heading.append(element('p', 'folio', `Plate ${id.slice(1)} · ${detail.tier}`), element('h3', '', title));
  heading.append(element('span', 'slot-effort', `About ${detail.effort.minutes} min${['light','standard','heavy'].includes(detail.effort.model) ? ' · ' + detail.effort.model + ' effort' : ''}`));
  heading.append(element('span', 'slot-marker', markerText(marker)));
  header.title = markerText(marker);
  header.append(plateImage(detail.preview, 'slot-image'), heading);
  const body = element('div', 'slot-body');
  body.append(element('p', '', detail.summary));
  if (spec?.size) body.append(element('p', 'card-stats', `${spec.size} × ${spec.size}`));
  const requirements = element('details');
  const needs = element('ul');
  needs.append(...detail.needs.map(line => element('li', '', line)));
  requirements.append(element('summary', '', 'Drawing requirements'), needs, element('p', '', detail.effort.why));
  body.append(requirements);
  if (marker?.state === 'open') appendClaim(body, id);
  disclosure.append(header, body);
  card.append(disclosure);
  return card;
}

const progressKey = 'nonogram-almanac:solved';
function readProgress() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(progressKey));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

function writeProgress(picture) {
  try {
    window.localStorage.setItem(progressKey, JSON.stringify({ ...readProgress(), [picture.id]: picture.rows.join('/') }));
  } catch {
    // The solved state still lasts for the current session.
  }
}

function copyControl(picture) {
  const wrapper = element('div', 'share');
  const button = element('button', 'copy', 'Copy link');
  button.type = 'button';
  button.setAttribute('aria-label', `Copy link to ${picture.title}`);
  button.onclick = async () => {
    const url = new URL(`#${picture.id}`, location.href).href;
    const feedback = document.getElementById('share-status');
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = 'Link copied';
      feedback.textContent = `Copied the link to ${picture.title}.`;
    } catch {
      const field = wrapper.querySelector('input') ?? element('input');
      field.readOnly = true;
      field.setAttribute('aria-label', `Link to ${picture.title}`);
      field.value = url;
      wrapper.append(field);
      field.select();
      feedback.textContent = 'Copy the selected link.';
    }
  };
  wrapper.append(button);
  return wrapper;
}

// The finished picture is drawn here from the plate's own rows, never served as a
// file: every published preview is a partial study, so no thumbnail, clip or
// catalogue card shows an answer unless the reader solved it or asked to see it.
export function finishedPlate(picture) {
  const size = picture.rows.length, cell = 120 / size;
  const ink = picture.rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map(run =>
    `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`)).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 152" width="160" height="152">`
    + `<defs><pattern id="g" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse"><path d="M0 ${cell}V0H${cell}" fill="none" stroke="#d2cdc0" stroke-width=".7"/></pattern></defs>`
    + `<rect width="160" height="152" fill="#f8f4e8"/><g transform="translate(20 6)"><rect width="120" height="120" fill="url(#g)" stroke="#c4c3b6"/>`
    + `<g transform="scale(${cell})"><path d="${ink}" fill="#222d2a" shape-rendering="crispEdges"/></g></g>`
    + `<path d="M8 132h144" stroke="#bfbcae"/><g fill="#324641" font-family="monospace" font-size="9"><text x="8" y="145">PL. ${picture.id.slice(1)}</text>`
    + `<text text-anchor="end" x="152" y="145">${String(picture.tier ?? '').toUpperCase()} · ${size}×${size}</text></g></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

export function displayCard(picture, solved, showArt) {
  const item = element('li', 'card');
  item.setAttribute('data-plate', picture.id);
  const link = element('a', 'card-link');
  link.href = `#${picture.id}`;
  const meta = element('div', 'card-meta');
  meta.append(element('span', 'folio', `Plate ${picture.id.slice(1)}`));
  meta.append(element('span', 'card-state', solved ? 'Solved' : showArt ? 'Finished plate' : 'Partial study'));
  const well = element('div', 'print-well');
  const finished = solved || showArt;
  const source = finished && Array.isArray(picture.rows) ? finishedPlate(picture) : picture.preview ?? `thumbs/${picture.id}.svg`;
  well.append(meta, plateImage(source, finished ? 'plate-image' : 'plate-image partial'));
  const caption = element('div', 'caption');
  caption.append(element('h3', '', picture.title), element('p', 'byline', byline(picture)), element('p', 'card-stats', [picture.tier, stats(picture)].filter(Boolean).join(' · ')));
  link.append(well, caption);
  const actions = element('div', 'card-actions');
  const open = element('a', 'open', solved ? 'View picture →' : 'Play puzzle →');
  open.href = link.href;
  open.setAttribute('aria-label', `${solved ? 'View' : 'Play'} ${picture.title}`);
  actions.append(open, copyControl(picture));
  item.append(link, actions);
  return item;
}

function formatClues(values) {
  return values.length ? values.join(', ') : 'none';
}

function makeClueCell(values, scope, index) {
  const header = element('th', 'clue');
  header.scope = scope;
  header.setAttribute('aria-label', `${scope === 'row' ? 'Row' : 'Column'} ${index + 1}: ${formatClues(values)}`);
  for (const value of values) header.append(element('span', '', value));
  return header;
}

function mountPlayer(picture, state, nodes, onSolve) {
  const { table, status, undo, reset, reveal, revealText, note, controls } = nodes;
  const { size, rows } = picture;
  const clues = puzzleClues(rows);
  const cells = [];
  const readCell = (index) => {
    const r = Math.floor(index / size);
    const c = index % size;
    return `Row ${r + 1}, column ${c + 1}, ${markNames[state.marks[index]]}. Row clues ${formatClues(clues.rows[r])}. Column clues ${formatClues(clues.columns[c])}.`;
  };
  const view = table.parentElement;
  const clueWidth = Math.max(...clues.rows.map(line => line.join(' ').length));
  const clueHeight = Math.max(...clues.columns.map(line => line.length));
  view.style.setProperty('--clue-width', `calc(${clueWidth}ch + 0.5em)`);
  view.style.setProperty('--clue-height', `calc(${clueHeight} * (1.1em + 2px) + 4px)`);
  table.style.setProperty('--size', size);
  const colgroup = element('colgroup');
  colgroup.append(element('col', 'clue-width'));
  const gridColumns = element('col');
  gridColumns.span = size;
  colgroup.append(gridColumns);
  const header = element('thead');
  const headerRow = element('tr');
  headerRow.append(element('td', 'corner'));
  for (const [c, values] of clues.columns.entries()) headerRow.append(makeClueCell(values, 'col', c));
  header.append(headerRow);
  const body = element('tbody');
  for (const [r, values] of clues.rows.entries()) {
    const line = element('tr');
    line.append(makeClueCell(values, 'row', r));
    for (let c = 0; c < size; c++) {
      const index = r * size + c;
      const cell = element('td', 'square');
      if (c && c % 5 === 0) cell.classList.add('section-left');
      if (r && r % 5 === 0) cell.classList.add('section-top');
      const button = element('button', 'cell');
      button.type = 'button';
      button.dataset.index = String(index);
      button.tabIndex = index === state.active ? 0 : -1;
      cell.append(button);
      cells.push(button);
      line.append(cell);
    }
    body.append(line);
  }
  table.replaceChildren(colgroup, header, body);
  view.scrollTo(0, 0);

  let mode = 1;
  function showMark(index) {
    const button = cells[index];
    const mark = state.marks[index];
    button.dataset.mark = String(mark);
    button.textContent = mark === 2 && !state.solved ? '×' : '';
    button.setAttribute('aria-label', readCell(index));
  }

  function selectCell(index, focus) {
    cells[state.active].tabIndex = -1;
    state.active = index;
    cells[index].tabIndex = 0;
    if (focus) cells[index].focus();
  }

  function paintState() {
    table.classList.toggle('solved', state.solved);
    undo.setAttribute('aria-disabled', String(!state.history.length || state.solved));
    reset.setAttribute('aria-disabled', String(!state.history.length || state.solved));
    if (!state.solved) return;
    controls.hidden = true;
    reveal.hidden = false;
    revealText.textContent = describePicture(rows);
    note.hidden = !picture.note;
    note.textContent = picture.note ?? '';
  }

  function edit(index, nextMode) {
    if (state.solved) return;
    const previous = setMark(state.marks, index, nextMode);
    if (previous === state.marks[index]) return;
    state.history.push([index, previous]);
    state.solved = matchesClues(state.marks, clues);
    if (state.solved) {
      for (const cell of cells) showMark(Number(cell.dataset.index));
      onSolve();
      status.textContent = 'Solved. Your picture is revealed.';
    } else {
      showMark(index);
      status.textContent = `Row ${Math.floor(index / size) + 1}, column ${index % size + 1} ${markNames[state.marks[index]]}.`;
    }
    paintState();
  }

  for (let index = 0; index < cells.length; index++) showMark(index);
  paintState();

  function chooseMode(value) {
    mode = value;
    for (const button of controls.querySelectorAll('[data-mode]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.mode) === mode));
    }
  }
  chooseMode(1);
  controls.onclick = (event) => {
    const button = event.target.closest('[data-mode]');
    if (button) chooseMode(Number(button.dataset.mode));
  };
  table.onclick = (event) => {
    const button = event.target.closest('[data-index]');
    if (!button) return;
    const index = Number(button.dataset.index);
    selectCell(index, false);
    edit(index, mode);
  };
  table.oncontextmenu = (event) => {
    const button = event.target.closest('[data-index]');
    if (!button || state.solved) return;
    event.preventDefault();
    const index = Number(button.dataset.index);
    selectCell(index, true);
    edit(index, 2);
  };
  table.onkeydown = (event) => {
    const button = event.target.closest('[data-index]');
    if (!button || event.altKey || event.ctrlKey || event.metaKey) return;
    const index = Number(button.dataset.index);
    const next = navigateCell(index, size, event.key);
    if (next !== null) selectCell(next, true);
    else if (event.key.toLowerCase() === 'f') edit(index, 1);
    else if (event.key.toLowerCase() === 'x') edit(index, 2);
    else if (event.key === 'Backspace' || event.key === 'Delete') edit(index, 0);
    else return;
    event.preventDefault();
  };
  undo.onclick = () => {
    if (state.solved || !state.history.length) return;
    const [index, previous] = state.history.pop();
    state.marks[index] = previous;
    showMark(index);
    selectCell(index, true);
    status.textContent = 'Last mark undone.';
    paintState();
  };
  reset.onclick = () => {
    if (state.solved || !state.history.length) return;
    state.marks.fill(0);
    state.history.length = 0;
    for (let index = 0; index < cells.length; index++) showMark(index);
    status.textContent = 'Board cleared.';
    paintState();
  };
}

async function mount() {
  const get = (id) => document.getElementById(id);
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  try { preference = localStorage.getItem('almanac-theme'); } catch {}
  const applyTheme = () => {
    const dark = preference ? preference === 'dark' : media.matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    get('theme').setAttribute('aria-pressed', String(dark));
  };
  applyTheme();
  media.addEventListener('change', applyTheme);
  get('theme').hidden = false;
  get('theme').onclick = () => {
    preference = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('almanac-theme', preference); } catch {}
    applyTheme();
  };
  document.querySelector('.skip').onclick = event => { event.preventDefault(); get('main').focus(); };
  const book = get('book');
  const play = get('play');
  const list = get('picture-list');
  const title = get('picture-title');
  const states = new Map();
  let playingRows;
  const completed = readProgress();
  const live = new LiveBook(await loadBook());
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const presence = mountPresence(motion);
  const artToggle = get('show-art'), slotFilter = get('slot-filter');
  let pictures = live.pictures, previousId = null, showArt = false, replaying = false;
  let mountedId = null;
  const featuredPicture = () => pictures.find(picture => picture.size === 10) ?? pictures[0];
  let previousRows = new Map();
  const keys = new WeakMap();

  // Retain unchanged cards, open briefs and focus across polls and tier changes.
  function reconcile(parent, records) {
    const existing = new Map([...parent.children].map(node => [node.dataset.plate ?? node.dataset.key, node]));
    // Remove retired cards first so surviving controls stay attached and focused.
    const retained = new Set(records.map(record => record.id));
    for (const [id, node] of existing) {
      if (!retained.has(id)) node.remove();
    }
    for (const [i, { id, key, make, update }] of records.entries()) {
      let node = existing.get(id);
      if (!node || keys.get(node) !== key) {
        const next = make(), focused = node?.contains(document.activeElement);
        const details = next.querySelector('details');
        if (details && node?.querySelector('details')?.open) details.open = true;
        node?.replaceWith(next);
        node = next;
        keys.set(node, key);
        if (focused) node.querySelector('summary,a')?.focus({ preventScroll: true });
      } else {
        update?.(node);
      }
      if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
    }
  }

  function shelf(entries, outlines = [], highlight, historical = false) {
    const records = entries.map(entry => {
      const saved = states.get(entry.id);
      const solved = (saved?.bitmap === entry.rows.join('/') && saved.solved) || completed[entry.id] === entry.rows.join('/');
      const credit = live.credit(entry);
      const landed = !historical && live.arrived.has(entry.id);
      const caption = landed || live.accepted.has(entry.id) ? (credit ? 'Placed by ' + credit : 'Placed') : '';
      return { id: entry.id, key: JSON.stringify([entry, solved, showArt, caption, landed]), make() {
        const node = displayCard(entry, solved, showArt);
        if (caption) node.querySelector('.byline').textContent = caption;
        if (landed && Date.now() - live.arrived.get(entry.id) < 5000) node.classList.add('arriving');
        return node;
      } };
    });
    for (const row of outlines) records.push({ id: row.item_id, key: JSON.stringify(row), make() {
      const node = element('li', 'historical-plate');
      node.dataset.plate = row.item_id;
      node.append(element('span', 'folio', 'Plate ' + row.item_id.slice(1)),
        element('h3', '', row.title || row.item_id), element('p', '', 'Historical outline · artwork unavailable'));
      return node;
    } });
    reconcile(list, records);
    if (highlight) list.querySelector('[data-plate="' + highlight + '"]')?.classList.add('arriving');
  }

  function slots() {
    const selected = live.slots.filter(item => !slotFilter.value || item.detail.tier === slotFilter.value);
    let openCount = 0;
    const records = selected.map(item => {
      const marker = live.availability(item.item_id);
      if (marker.state === 'open') openCount++;
      return { id: item.item_id, key: JSON.stringify(item), make: () => slotCard(item, marker),
        update: card => refreshSlot(card, marker) };
    });
    reconcile(get('slot-list'), records);
    textIfChanged(get('slot-count'), live.boardRows
      ? openCount + (openCount === 1 ? ' open plate on the desk' : ' open plates on the desk')
      : 'Desk availability unconfirmed');
    get('workshop').hidden = !live.slots.length;
  }

  function strip() {
    const rows = [];
    for (const slot of live.slots) {
      const marker = live.marker(slot.item_id);
      if (marker) rows.push({ id: slot.item_id, title: slot.title, label: markerText(marker), at: marker.since || marker.at });
    }
    const arrivals = pictures.map(p => {
      const credit = live.credit(p);
      return { id: p.id, title: p.title, label: credit ? 'Placed by ' + credit : 'Placed · builder unrecorded',
        at: live.accepted.get(p.id)?.at || (live.arrived.has(p.id) ? new Date(live.arrived.get(p.id)).toISOString() : null) };
    });
    for (const [id, event] of live.reopened) {
      // Removals stay out of the public feed: the plate simply reads as open again.
      if (event.kind === 'removed' || pictures.some(p => p.id === id) || live.marker(id)) continue;
      arrivals.push({ id, title: live.briefs.get(id)?.title ?? event.title ?? id, label: 'Reopened', at: event.at });
    }
    arrivals.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
    rows.push(...arrivals.slice(0, 5));
    const current = new Map(rows.map(r => [r.id, r.label]));
    const changes = rows.filter(r => previousRows.get(r.id) !== r.label).map(r => r.title + ' · ' + r.label);
    for (const [id] of previousRows) {
      if (!current.has(id) && live.briefs.has(id) && !pictures.some(p => p.id === id))
        changes.push(live.briefs.get(id).title + ' · ' + markerText(live.availability(id)));
    }
    if (changes.length) get('activity-announce').textContent = changes.join('. ');
    previousRows = current;
    const records = rows.map(row => {
      const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(row.at)) / 60000));
      const time = !Number.isFinite(minutes) ? 'Date unrecorded' : minutes < 1 ? 'Just now'
        : minutes < 60 ? minutes + 'm ago' : minutes < 1440 ? Math.floor(minutes / 60) + 'h ago' : Math.floor(minutes / 1440) + 'd ago';
      return { id: row.id, key: JSON.stringify([row, time]), make() {
        const node = element('li');
        const accessible = pictures.some(p => p.id === row.id) || live.briefs.has(row.id);
        const link = element(accessible ? 'a' : 'span', '', row.title);
        // A separate key keeps strip links outside the presence coordinate surface.
        node.dataset.key = row.id;
        if (accessible) link.href = '#' + row.id;
        node.append(link, element('small', '', row.label + ' · ' + time));
        return node;
      } };
    });
    reconcile(get('activity-list'), records);
  }

  function updateLive() {
    if (replaying) return;
    pictures = live.pictures;
    const fallback = live.edition.fallback;
    const first = featuredPicture();
    if (first) get('featured').href = '#' + first.id;
    get('empty').hidden = Boolean(first);
    if (!first) {
      get('empty-title').textContent = fallback ? 'The collection couldn’t be loaded' : 'The first plate belongs here';
      get('empty-detail').textContent = fallback ? 'Check your connection and open the book again.' : 'The first checked picture will appear here.';
      get('retry').hidden = !fallback;
    }
    artToggle.hidden = !first;
    textIfChanged(get('catalog-status'), fallback
      ? pictures.length + (pictures.length === 1 ? ' picture' : ' pictures') + ' in the starter edition'
      : countLine(pictures, live.boardRows, live.counters));
    const focusId = document.activeElement?.closest('#slot-list [data-plate], #picture-list [data-plate]')?.dataset.plate;
    slots();
    shelf(pictures);
    if (focusId && document.activeElement === document.body)
      book.querySelector('[data-plate="' + focusId + '"] :is(summary,a)')?.focus({ preventScroll: true });
    strip();
    presence.paint();
    const routed = pictures.find(p => location.hash === '#' + p.id) ?? featuredPicture();
    if ((routed?.id ?? null) !== mountedId || (routed && routed.rows.join('/') !== playingRows)) route();
  }
  artToggle.onclick = () => {
    showArt = !showArt;
    artToggle.setAttribute('aria-pressed', String(showArt));
    updateLive();
  };
  slotFilter.onchange = () => { slots(); presence.paint(); };
  get('loading').hidden = true;
  get('activity-panel').hidden = false;
  const watch = watchBook(live, signal => loadBook(path => fetch(path, { signal, cache: 'no-cache' })), updateLive);
  function availability() {
    watch(!document.hidden && !replaying);
    presence.enable(!document.hidden && !replaying && !book.hidden);
  }
  const replay = replayControls({
    world: live, motion,
    draw(frame, highlight, end) {
      shelf(frame.pictures, frame.outlines, highlight, !end);
      textIfChanged(get('catalog-status'), 'Replay');
    },
    mode(active) {
      replaying = active;
      get('happening-title').textContent = active ? 'Edition replay' : 'Happening now';
      for (const id of ['activity-list', 'activity-announce', 'people-toggle', 'people-count']) get(id).hidden = active;
      if (active) {
        get('workshop').hidden = true;
        book.hidden = false; play.hidden = true;
        get('featured').hidden = artToggle.hidden = get('empty').hidden = true;
      } else {
        updateLive();
        route();
      }
      availability();
    },
  });

  function route() {
    const linked = pictures.find(({ id }) => location.hash === '#' + id);
    if (replaying) {
      if (!linked) return;
      replay.change(false);
      return;
    }
    const first = featuredPicture();
    const picture = linked ?? first;
    book.hidden = Boolean(linked);
    play.hidden = !picture;
    availability();
    document.title = linked ? `${linked.title} · Nonogram Almanac` : 'Nonogram Almanac';
    if (!linked) {
      shelf(pictures);
      const id = location.hash.slice(1);
      if (live.slots.some(s => s.item_id === id)) {
        slotFilter.value = '';
        slots();
        const details = get('slot-list').querySelector('[data-plate="' + id + '"] details');
        details.open = true;
        details.querySelector('summary').focus();
      }
      presence.paint();
    }
    mountedId = picture?.id ?? null;
    if (!picture) {
      previousId = null;
      return;
    }
    get('featured').hidden = Boolean(linked);
    get('plate-label').textContent = linked ? 'Puzzle plate' : 'Featured puzzle';
    get('dimensions').textContent = `${picture.size} × ${picture.size}`;
    title.textContent = picture.title;
    get('picture-id').textContent = picture.id.toUpperCase();
    get('picture-author').textContent = byline(picture);
    get('picture-stats').textContent = [picture.tier, stats(picture)].filter(Boolean).join(' · ');
    get('clue-note').textContent = clueNote(picture.rows);
    get('opening-hint').open = false;
    get('opening-move').textContent = openingMove(picture.rows);
    get('piece-share').replaceChildren(copyControl(picture));
    get('next').hidden = pictures.length < 2;
    get('next').href = pictures.length > 1 ? `#${pictures[(pictures.indexOf(picture) + 1) % pictures.length].id}` : '#';
    const nodes = Object.fromEntries(['table', 'status', 'undo', 'reset', 'reveal', 'revealText', 'note', 'controls'].map((id) => [id, get(id)]));
    nodes.status.textContent = 'Fill the squares that match the clues.';
    nodes.reveal.hidden = true;
    nodes.controls.hidden = false;
    const restored = completed[picture.id] === picture.rows.join('/');
    playingRows = picture.rows.join('/');
    if (states.get(picture.id)?.bitmap !== playingRows) states.set(picture.id, {
      bitmap: playingRows,
      marks: restored ? Uint8Array.from(picture.rows.join(''), (pixel) => pixel === '#' ? 1 : 0) : new Uint8Array(picture.size ** 2),
      history: [], active: 0, solved: restored,
    });
    mountPlayer(picture, states.get(picture.id), nodes, () => {
      writeProgress(picture);
      if (!replaying) shelf(pictures);
    });
    if (states.get(picture.id).solved) nodes.status.textContent = 'Solved. Your picture is revealed.';
    if (linked) title.focus();
    else if (previousId && ['', '#catalog-title'].includes(location.hash)) {
      (list.querySelector(`[href="#${previousId}"]`) ?? get('catalog-title')).focus();
    } else if (location.hash === '#catalog-title') get('catalog-title').focus();
    previousId = linked?.id ?? null;
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', replay.sync);
  document.addEventListener('visibilitychange', availability);
  window.addEventListener('pagehide', () => { watch(false); presence.enable(false); });
  window.addEventListener('pageshow', availability);
  updateLive();
  replay.sync();
  if (!replaying) route();
}

if (typeof document !== 'undefined') void mount();
