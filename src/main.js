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
    return { pictures: data.pictures, fallback: false };
  } catch {
    const seeds = await Promise.allSettled(seedIds.map(async (id) => {
      const entry = await getJson(fetcher, `./pictures/${id}.json`);
      const size = bitmapSize(entry);
      if (entry.id !== id) throw new Error('Wrong picture');
      return { ...entry, size, filled: countInk(entry.rows), line_logic: true, author: 'Loopfunder' };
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

function thumbnail(picture, solved) {
  const sample = element('div', 'thumbnail');
  sample.setAttribute('aria-hidden', 'true');
  const pixels = solved ? picture.rows : picture.rows.map((_, r) =>
    picture.rows.map((_, c) => (r === 0 || c === 0 || (r + 2 * c) % 13 === 0) ? '#' : '.').join(''));
  sample.style.setProperty('--size', picture.size);
  for (const row of pixels) {
    for (const pixel of row) sample.append(element('span', pixel === '#' ? 'ink' : ''));
  }
  return sample;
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

function displayCard(picture, solved) {
  const item = element('li', 'card');
  const link = element('a', 'card-link');
  link.href = `#${picture.id}`;
  const meta = element('div', 'card-meta');
  meta.append(element('span', 'folio', picture.id.toUpperCase()));
  meta.append(element('span', '', solved ? 'Solved' : `${picture.size} × ${picture.size}`));
  link.append(meta, thumbnail(picture, solved), element('h3', '', picture.title),
    element('p', 'byline', byline(picture)), element('p', 'card-stats', `${picture.filled} filled · ${picture.line_logic ? 'Line logic' : 'Search proof'}`));
  item.append(link);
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
  const book = get('book');
  const play = get('play');
  const list = get('picture-list');
  const title = get('picture-title');
  const states = new Map();
  const completed = readProgress();
  const { pictures, fallback } = await loadBook();
  get('catalog-status').textContent = pictures.length
    ? `${pictures.length} ${pictures.length === 1 ? 'picture' : 'pictures'}${fallback ? ' in the starter edition' : ''}`
    : 'No pictures are available.';
  let previousId = null;

  function route() {
    const picture = pictures.find(({ id }) => window.location.hash === `#${id}`);
    book.hidden = Boolean(picture);
    play.hidden = !picture;
    if (!picture) {
      list.replaceChildren(...pictures.map((entry) => displayCard(entry, states.get(entry.id)?.solved
        || completed[entry.id] === entry.rows.join('/'))));
      if (previousId) (list.querySelector(`[href="#${previousId}"]`) ?? get('catalog-title')).focus();
      previousId = null;
      return;
    }
    previousId = picture.id;
    title.textContent = picture.title;
    get('picture-id').textContent = picture.id.toUpperCase();
    get('picture-author').textContent = byline(picture);
    get('picture-stats').textContent = stats(picture);
    get('next').href = pictures.length > 1 ? `#${pictures[(pictures.indexOf(picture) + 1) % pictures.length].id}` : '#';
    const nodes = Object.fromEntries(['table', 'status', 'undo', 'reset', 'reveal', 'revealText', 'note', 'controls'].map((id) => [id, get(id)]));
    nodes.status.textContent = '';
    nodes.reveal.hidden = true;
    nodes.controls.hidden = false;
    const restored = completed[picture.id] === picture.rows.join('/');
    if (!states.has(picture.id)) states.set(picture.id, {
      marks: restored ? Uint8Array.from(picture.rows.join(''), (pixel) => pixel === '#' ? 1 : 0) : new Uint8Array(picture.size ** 2),
      history: [], active: 0, solved: restored,
    });
    mountPlayer(picture, states.get(picture.id), nodes, () => writeProgress(picture));
    title.focus();
  }

  window.addEventListener('hashchange', route);
  route();
}

if (typeof document !== 'undefined') void mount();
