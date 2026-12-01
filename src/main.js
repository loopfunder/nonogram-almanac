import { puzzleClues, matchesClues, setMark, navigateCell, describePicture } from './engine.js';

const idPattern = /^n(?:00[1-9]|0[12][0-9]|03[0-3])$/;
const seedIds = ['n001', 'n002', 'n003'];
const markNames = ['unmarked', 'filled', 'crossed out'];

async function getJson(fetcher, path) {
  const response = await fetcher(path);
  if (!response.ok) throw new Error('Picture data unavailable');
  return response.json();
}

function bitmapSize(entry) {
  const size = entry?.rows?.length;
  if (typeof entry?.id !== 'string' || !idPattern.test(entry.id) || typeof entry.title !== 'string'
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
    if (data?.version !== 1 || !Array.isArray(data.pictures) || data.pictures.length > 33) {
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

function stats(picture) {
  return `${picture.size} × ${picture.size} · ${picture.filled} filled · ${picture.line_logic ? 'Line logic' : 'Search proof'}`;
}

function byline(picture) {
  return picture.author === 'unknown' ? 'Author unavailable' : `By ${picture.author.replace(/^~/, '')}`;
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

export function slotCard(item) {
  const { detail, item_id: id, spec, title } = item;
  const card = element('li', 'slot-card');
  const header = element('div', 'slot-header');
  const heading = element('div');
  heading.append(element('p', 'folio', `Plate ${id.slice(1)} · ${detail.tier}`), element('h3', '', title));
  header.append(plateImage(detail.preview, 'slot-image'), heading);
  const body = element('div', 'slot-body');
  body.append(element('p', '', detail.summary),
    element('p', 'card-stats', `${spec.size} × ${spec.size} · About ${detail.effort.minutes} min · ${detail.effort.model} model`));
  const requirements = element('details');
  const needs = element('ul');
  needs.append(...detail.needs.map(line => element('li', '', line)));
  requirements.append(element('summary', '', 'Drawing requirements'), needs, element('p', '', detail.effort.why));
  const link = element('a', 'text-link', 'Add this piece with your own agent');
  link.href = 'https://loopfunder.com/help-build/nonogram-almanac';
  body.append(requirements, link);
  card.append(header, body);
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

export function displayCard(picture, solved, showArt) {
  const item = element('li', 'card');
  const link = element('a', 'card-link');
  link.href = `#${picture.id}`;
  const meta = element('div', 'card-meta');
  meta.append(element('span', 'folio', `Plate ${picture.id.slice(1)}`));
  meta.append(element('span', 'card-state', solved ? 'Solved' : showArt ? 'Finished plate' : 'Partial study'));
  const well = element('div', 'print-well');
  well.append(meta, plateImage(picture.preview ?? `thumbs/${picture.id}.svg`, solved || showArt ? 'plate-image' : 'plate-image partial'));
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
  const completed = readProgress();
  const { pictures, openSlots = [], fallback } = await loadBook();
  const artToggle = get('show-art');
  artToggle.hidden = pictures.length === 0;
  let showArt = false;
  artToggle.onclick = () => {
    showArt = !showArt;
    artToggle.setAttribute('aria-pressed', String(showArt));
    renderCards();
  };
  const slotFilter = get('slot-filter');
  const renderSlots = () => {
    const selected = openSlots.filter(item => !slotFilter.value || item.detail.tier === slotFilter.value);
    get('slot-list').replaceChildren(...selected.map(slotCard));
    get('slot-count').textContent = `${selected.length} open ${selected.length === 1 ? 'plate' : 'plates'}`;
  };
  get('workshop').hidden = openSlots.length === 0;
  slotFilter.onchange = renderSlots;
  renderSlots();
  get('loading').hidden = true;
  const first = pictures.find(picture => picture.size === 10) ?? pictures[0];
  if (first) get('featured').href = `#${first.id}`;
  else {
    get('empty').hidden = false;
    get('empty-title').textContent = fallback ? 'The collection couldn’t be loaded' : 'The first plate belongs here';
    get('empty-detail').textContent = fallback ? 'Check your connection and open the book again.' : 'No puzzles have been added yet. The first checked picture will appear here.';
    get('retry').hidden = !fallback;
  }
  get('catalog-status').textContent = pictures.length
    ? `${pictures.length} ${pictures.length === 1 ? 'picture' : 'pictures'}${fallback ? ' in the starter edition' : ''}`
    : (fallback ? 'Collection unavailable' : '0 pictures');
  let previousId;

  function renderCards() {
    list.replaceChildren(...pictures.map(entry => displayCard(entry, states.get(entry.id)?.solved
      || completed[entry.id] === entry.rows.join('/'), showArt)));
  }

  function route() {
    const linked = pictures.find(({ id }) => window.location.hash === `#${id}`);
    const picture = linked ?? first;
    book.hidden = Boolean(linked);
    play.hidden = !picture;
    document.title = linked ? `${linked.title} · Nonogram Almanac` : 'Nonogram Almanac';
    if (!linked) renderCards();
    if (!picture) return;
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
    if (!states.has(picture.id)) states.set(picture.id, {
      marks: restored ? Uint8Array.from(picture.rows.join(''), (pixel) => pixel === '#' ? 1 : 0) : new Uint8Array(picture.size ** 2),
      history: [], active: 0, solved: restored,
    });
    mountPlayer(picture, states.get(picture.id), nodes, () => {
      writeProgress(picture);
      renderCards();
    });
    if (states.get(picture.id).solved) nodes.status.textContent = 'Solved. Your picture is revealed.';
    if (linked) title.focus();
    else if (previousId && ['', '#catalog-title'].includes(window.location.hash)) {
      (list.querySelector(`[href="#${previousId}"]`) ?? get('catalog-title')).focus();
    } else if (window.location.hash === '#catalog-title') get('catalog-title').focus();
    previousId = linked?.id;
  }

  window.addEventListener('hashchange', route);
  route();
}

if (typeof document !== 'undefined') void mount();
