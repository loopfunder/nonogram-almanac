#!/usr/bin/env node
// Checks picture data. CI passes only trusted base directories and the gate's
// scratch record. Direct use defaults to this checkout's specs and pictures.
import { createHash } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { decodeUtf8, finish, readBoundedFile, summary } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';
import { countSolutions, deriveClues, MAX_LINE_CHECKS } from './lib/nonogram-solver.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const MAX_BYTES = 4096;
export const ORIGINAL_IDS = Object.freeze(Array.from({ length: 33 }, (_, index) => `n${String(index + 1).padStart(3, '0')}`));
export const SAMPLER_IDS = Object.freeze(Array.from({ length: 200 }, (_, i) => 'n' + (100 + i)));
export const IDS = Object.freeze([...ORIGINAL_IDS, ...SAMPLER_IDS]);
const ID_SET = new Set(IDS);
const FIELDS = new Set(['id', 'title', 'note', 'rows']);
const PLAIN = /^[\p{L}\p{M}\p{N} .,!?&+()'’“”"–—-]+$/u;
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
const DOTTED = /[\p{L}\p{N}]\p{M}*\.[\p{L}\p{N}]/u;
const SPEC_FIELDS = ['size', 'min_filled_pct', 'max_filled_pct', 'no_empty_lines', 'quality'];
const MIN_DIFFERING_PERCENT = 5;
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateSpec(spec) {
  if (!object(spec) || Object.keys(spec).length !== SPEC_FIELDS.length
    || !SPEC_FIELDS.every((key) => Object.hasOwn(spec, key))) return 'item spec must set size, min_filled_pct, max_filled_pct, no_empty_lines and quality';
  const { size, min_filled_pct: min, max_filled_pct: max, no_empty_lines: noEmpty } = spec;
  if (![10, 15, 20].includes(size)) return 'item spec size must be 10, 15 or 20';
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 30 || max > 70 || min > max) {
    return 'item spec needs ordered integer ink limits within 30 to 70 percent';
  }
  if (noEmpty !== true) return 'item spec no_empty_lines must be true';
  const bounds = { patterns: [1, size], splitLines: [0, 2 * size], clueKinds: [1, 2 * size], distance: [5, 50] };
  const q = spec.quality;
  if (!object(q) || Object.keys(q).length !== 4) return 'item spec needs four quality limits';
  for (const [name, [low, high]] of Object.entries(bounds)) {
    if (!Number.isInteger(q[name]) || q[name] < low || q[name] > high) {
      return `quality.${name} must be an integer from ${low} to ${high}`;
    }
  }
  return null;
}

export function loadCommission(dir, id) {
  if (!ID_SET.has(id)) throw new Error('invalid item id; use n001 to n033 or n100 to n299');
  const label = `desk/items/${id}.json`;
  let raw, item;
  try {
    const path = join(dir, id + '.json');
    if (!lstatSync(path).isFile()) throw new Error('not a regular commission');
    raw = readBoundedFile(path, 65536).toString('utf8');
  } catch {
    throw new Error(`no item spec found at ${label}`);
  }
  try {
    item = JSON.parse(raw);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
  if (!object(item) || item.item_id !== id || item.slot_path !== `pictures/${id}.json`) {
    throw new Error(`${label} must identify ${id} and its slot path`);
  }
  const error = validateSpec(item.spec);
  if (error) throw new Error(`${label}: ${error}`);
  return item;
}

export function loadSpec(dir, id) {
  return loadCommission(dir, id).spec;
}

// The founding edition is mandatory. Further folios exist only when installed on base.
export function commissionedItems(dir) {
  return IDS.filter(id => ORIGINAL_IDS.includes(id) || lstatSync(join(dir, id + '.json'), { throwIfNoEntry: false }))
    .map(id => loadCommission(dir, id));
}

// Bound reads independently of the gate, including direct and local use.
export function readPictureText(path) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const fd = openSync(path, flags);
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error('the picture must be a regular file');
    if (info.size > MAX_BYTES) throw new Error(`file is too large (max ${MAX_BYTES} bytes)`);
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(fd, buffer, length, buffer.length - length, null);
      if (!count) break;
      length += count;
    }
    if (!length) throw new Error('file is empty');
    if (length > MAX_BYTES) throw new Error(`file is too large (max ${MAX_BYTES} bytes)`);
    const { text, reason } = decodeUtf8(buffer.subarray(0, length));
    if (reason) throw new Error(reason);
    return text;
  } finally {
    closeSync(fd);
  }
}

function validateText(field, text, max) {
  if (typeof text !== 'string' || !text.length || text.trim() !== text) {
    throw new Error(`${field} must be nonempty text with no surrounding spaces`);
  }
  if ([...text].length > max) throw new Error(`${field} must be at most ${max} characters`);
  if (!PLAIN.test(text) || /[^\S ]/u.test(text) || INVISIBLE.test(text) || !/[\p{L}\p{N}]/u.test(text)) {
    throw new Error(`${field} must be plain text with at least one letter or number; see docs/FORMAT.md`);
  }
  if (DOTTED.test(text)) throw new Error(`${field} may not contain a web address or unspaced dotted words`);
}

export function parsePicture(text, expectedId, size) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) {
    throw new Error(`file must be JSON text of at most ${MAX_BYTES} bytes`);
  }
  let picture;
  try {
    picture = parseStrictJson(text, { maxDepth: 2, maxLength: MAX_BYTES });
  } catch (error) {
    throw new Error(`invalid picture JSON: ${error.message}`);
  }
  if (!object(picture)) throw new Error('the file must contain one JSON object');
  if (Object.keys(picture).some((field) => !FIELDS.has(field))) {
    throw new Error('unknown field: use only id, title, note and rows');
  }
  if (!ID_SET.has(picture.id)) throw new Error('id must be n001 to n033 or n100 to n299');
  if (picture.id !== expectedId) throw new Error(`id must match the assigned slot id ${expectedId}`);
  validateText('title', picture.title, 60);
  if (Object.hasOwn(picture, 'note')) validateText('note', picture.note, 200);
  if (!Array.isArray(picture.rows) || picture.rows.length !== size) {
    throw new Error(`rows must contain exactly ${size} rows`);
  }
  let filled = 0;
  const columnHasInk = Array(size).fill(false);
  for (const [r, row] of picture.rows.entries()) {
    if (typeof row !== 'string' || row.length !== size || /[^#.]/.test(row)) {
      throw new Error(`row ${r + 1} must contain exactly ${size} characters, using only # and .`);
    }
    if (!row.includes('#')) throw new Error(`row ${r + 1} is empty; add a filled cell`);
    for (let c = 0; c < size; c++) {
      if (row[c] === '#') {
        filled++;
        columnHasInk[c] = true;
      }
    }
  }
  const emptyColumn = columnHasInk.indexOf(false);
  if (emptyColumn !== -1) throw new Error(`column ${emptyColumn + 1} is empty; add a filled cell`);
  return { picture, filled };
}

// Use the coarsest exact square-pixel representation. Every block must
// be uniform on the same aligned grid; a single changed pixel is preserved.
function nativePixels(rows) {
  const size = rows.length;
  for (let scale = size; scale >= 2; scale--) {
    if (size % scale !== 0) continue;
    const grid = [];
    let uniform = true;
    for (let r = 0; r < size && uniform; r++) {
      const top = rows[r - r % scale];
      if (rows[r] !== top) {
        uniform = false;
        break;
      }
      if (r % scale !== 0) continue;
      let line = '';
      for (let c = 0; c < size; c += scale) {
        if (top.slice(c, c + scale) !== top[c].repeat(scale)) {
          uniform = false;
          break;
        }
        line += top[c];
      }
      grid.push(line);
    }
    if (uniform) return grid;
  }
  return rows;
}

function* bitmapForms(rows) {
  let grid = rows;
  for (let turn = 0; turn < 4; turn++) {
    const normal = grid.join('/');
    const mirror = grid.map((row) => [...row].reverse().join('')).join('/');
    for (const key of [normal, mirror]) {
      yield key;
      yield key.replace(/[.#]/g, (cell) => cell === '#' ? '.' : '#');
    }
    grid = grid.map((_, r) => grid.map((row) => row[r]).reverse().join(''));
  }
}

export function canonicalKey(rows) {
  return [...bitmapForms(nativePixels(rows))].sort()[0];
}

// Sixty is the least common multiple of all supported sides. Equal-area
// sampling on this lattice is exact even for comparisons between 15 and 20.
function normalizedBitmap(rows) {
  const scale = 60 / rows.length;
  return rows.map(row => [...row].map(cell => cell.repeat(scale)).join('').repeat(scale)).join('');
}

export function pictureReference(name, rows, distance = 5) {
  return { name, key: canonicalKey(rows), rows, distance, normalized: normalizedBitmap(rows) };
}

function minimumCellDistance(forms, bitmap) {
  let minimum = bitmap.length;
  for (const form of forms) {
    let differences = 0;
    for (let i = 0; i < bitmap.length; i++) {
      // The row separators are identical in every same-size form.
      if (form[i] !== bitmap[i]) differences++;
    }
    minimum = Math.min(minimum, differences);
  }
  return minimum;
}

const formatRows = Array.from({ length: 10 }, (_, r) => '#'.repeat(10 - r).padEnd(10, '.'));
// Fingerprints of the four retired teaching plates, using the same orientation
// and exact-scale normalization as the collection's duplicate check.
const retiredStudies = new Map([
  ['f4d59128db0f54c8f8e45c002f40400153e0baeba4879357697946ff9176734e', 'Bell Buoy'],
  ['0be6f3e3538044bf9dd36775ed4618e6cea62d15bf1a12b3508f29018c96a626', 'First Boil'],
  ['258c987ec3249f4525c72ce24cc84dbcb62078efc50887d773a039605e268929', 'The Station Pilot'],
  ['9222f71403162878cd9059b86b0b955c7becb6e05380efc57dcb95009813d624', 'Running Before the Wind'],
]);

const workedExample = pictureReference('Sand steps in docs/FORMAT.md', formatRows);

export function readLegacy(specs) {
  const file = join(specs, '..', 'legacy.json');
  if (!statSync(file, { throwIfNoEntry: false })) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function isArchived(legacy, id, text) {
  return Object.hasOwn(legacy, id) && legacy[id] === createHash('sha256').update(text).digest('hex');
}

export function loadExistingKeys(dir, skipPath, specs, legacy = {}) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('could not read the folder of base pictures');
  }
  const keys = [];
  // Fixed slot names avoid unbounded directory enumeration and exclude index.json.
  for (const id of IDS) {
    const name = `${id}.json`;
    const path = resolve(dir, name);
    if (path === skipPath) continue;
    try {
      const text = readPictureText(path);
      const size = JSON.parse(text)?.rows?.length;
      if (![10, 15, 20].includes(size)) throw new Error('invalid size');
      const { picture } = parsePicture(text, id, size);
      const distance = specs && !isArchived(legacy, id, text) ? loadSpec(specs, id).quality.distance : 5;
      keys.push(pictureReference(name, picture.rows, distance));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`could not verify base picture ${name}; ask the maintainer to inspect it`);
    }
  }
  return keys;
}

export function checkPicture(text, { expectedId, spec, existing = [], archived = false, maxLineChecks = MAX_LINE_CHECKS }) {
  const rejected = (reason) => ({ ok: false, errors: [reason], stats: null });
  const specError = validateSpec(spec);
  if (specError) return rejected(specError);
  const { size, min_filled_pct: min, max_filled_pct: max } = spec;
  let picture, filled;
  try {
    ({ picture, filled } = parsePicture(text, expectedId, size));
  } catch (error) {
    return rejected(error.message);
  }
  if (filled * 100 < min * size * size || filled * 100 > max * size * size) {
    return rejected(`grid has ${filled} filled cells out of ${size * size}; use ${min} to ${max} percent ink inclusive`);
  }
  const { rows } = picture;
  const key = canonicalKey(rows);
  const study = retiredStudies.get(createHash('sha256').update(key).digest('hex'));
  if (study) return rejected(`“${study}” is a retired worked example; draw an original picture for this plate`);
  const copy = existing.find((entry) => entry.key === key);
  if (copy) {
    const limit = archived ? MIN_DIFFERING_PERCENT : Math.max(spec.quality.distance, copy.distance);
    return rejected(`copy of pictures/${copy.name} under a turn, mirror, color inversion or exact pixel scaling; 0 percent differs, need at least ${limit} percent`);
  }

  const sameSize = existing.filter((entry) => entry.rows?.length === size);
  if (sameSize.length) {
    const forms = [...bitmapForms(rows)];
    const cells = size * size;
    for (const entry of sameSize) {
      const differences = minimumCellDistance(forms, entry.rows.join('/'));
      if (differences * 100 < MIN_DIFFERING_PERCENT * cells) {
        const limit = archived ? MIN_DIFFERING_PERCENT : Math.max(spec.quality.distance, entry.distance);
        const needed = Math.ceil(cells * limit / 100);
        return rejected(`too close to pictures/${entry.name}: ${differences} of ${cells} cells differ after the best turn, mirror or color inversion; need ${limit} percent (${needed - differences} more cells)`);
      }
    }
  }

  const distinctRows = new Set(rows).size;
  const distinctColumns = new Set(rows.map((_, c) => rows.map((row) => row[c]).join(''))).size;
  const minimumPatterns = Math.ceil(size / 4);
  if (Math.min(distinctRows, distinctColumns) < minimumPatterns) {
    return rejected(`grid is too simple: found ${distinctRows} distinct row patterns and ${distinctColumns} distinct column patterns; use at least ${minimumPatterns} of each`);
  }

  const clues = deriveClues(rows);
  if (!archived) {
    const peers = [...existing, workedExample];
    const forms = [...bitmapForms(rows)].map(form => normalizedBitmap(form.split('/')));
    for (const peer of peers) {
      const limit = Math.max(spec.quality.distance, peer.distance);
      const differences = minimumCellDistance(forms, peer.normalized);
      const minimum = Math.ceil(3600 * limit / 100);
      if (differences < minimum) {
        return rejected(`too close to ${peer.name}: ${differences} of 3600 normalized squares differ; need ${limit} percent (${minimum - differences} more squares)`);
      }
    }
    const lines = [...clues.rows, ...clues.columns];
    const measures = [
      [distinctRows, spec.quality.patterns, 'distinct row patterns'],
      [distinctColumns, spec.quality.patterns, 'distinct column patterns'],
      [lines.filter(line => line.length > 1).length, spec.quality.splitLines, 'lines with separated runs'],
      [new Set(lines.map(line => line.join(','))).size, spec.quality.clueKinds, 'different ordered clues'],
    ];
    for (const [value, minimum, label] of measures) {
      if (value < minimum) return rejected(`${value} ${label}; this slot needs at least ${minimum} (add ${minimum - value})`);
    }
  }
  const proof = countSolutions(clues, { maxLineChecks });
  if (proof.solutions === null) return rejected(`too large to verify within ${proof.lineChecks} line checks; try simplifying intersecting runs`);
  if (proof.solutions === 2) return rejected('the clues have more than one solution; change some pixels to break the ambiguity');
  if (proof.solutions !== 1) return rejected('could not verify the source bitmap against its clues; ask the maintainer to inspect this result');
  return { ok: true, errors: [], stats: { size, filled, line_logic: proof.lineLogic, line_checks: proof.lineChecks } };
}

function verdict(id, result) {
  const { ok, errors, stats } = result;
  const details = stats && `${id} (${stats.size} x ${stats.size}, ${stats.filled} filled, ${stats.line_logic ? 'line logic' : 'search proof'})`;
  return { stage: 'nonogram', accepted: ok, item_id: id, reason: errors[0], summary: details, stats };
}

export function checkFile({ file, itemId, specs, existing, skipPath, published = false }) {
  const text = readPictureText(file);
  const legacy = readLegacy(specs);
  return verdict(itemId, checkPicture(text, {
    archived: published && isArchived(legacy, itemId, text),
    expectedId: itemId,
    spec: loadSpec(specs, itemId),
    existing: loadExistingKeys(existing, skipPath, specs, legacy),
  }));
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(['gate', 'out', 'id', 'existing', 'specs'].map((option) => [option, { type: 'string' }])),
  });
  const out = values.out ? resolve(values.out) : null;
  let result;
  try {
    if (values.gate) {
      const gate = JSON.parse(readFileSync(values.gate, 'utf8'));
      const id = gate?.item_id;
      if (!['add', 'remove'].includes(gate?.kind)) throw new Error('gate.json has an unknown kind');
      if (!ID_SET.has(id) || gate.path !== `pictures/${id}.json`) {
        throw new Error(`gate.json for a ${gate.kind === 'remove' ? 'removal' : 'submission'} has no valid path or item id`);
      }
      if (gate.kind === 'remove') {
        if (SAMPLER_IDS.includes(id)) loadSpec(values.specs, id);
        result = { stage: 'nonogram', kind: 'remove', accepted: true, item_id: id, summary: `removal of ${gate.path} by the desk` };
      } else {
        if (gate.file !== 'submission.json') throw new Error('gate.json has an invalid add record');
        if (!values.existing || !values.specs) throw new Error('CI needs --existing and --specs from the base checkout');
        result = checkFile({
          file: join(dirname(values.gate), 'submission.json'), itemId: id,
          existing: values.existing, specs: values.specs,
        });
      }
    } else if (positionals.length === 1) {
      const file = resolve(positionals[0]);
      result = checkFile({
        file, itemId: values.id ?? basename(file, '.json'), specs: values.specs ?? join(ROOT, 'desk/items'),
        existing: values.existing ?? join(ROOT, 'pictures'), skipPath: file,
      });
    } else {
      throw new Error('usage: node tools/desk-check/nonogram.mjs <picture.json> [--id n004] [--existing pictures] [--specs desk/items]');
    }
  } catch (error) {
    result = {
      stage: 'nonogram', accepted: false,
      reason: error.code ? 'could not open a required regular file; check the path and permissions' : error.message,
    };
  }
  const { item_id: id, accepted, reason, stats } = result;
  summary(`### desk-check: ${accepted ? 'accepted' : 'rejected'}\n\n${stats ? `${result.summary}; ${stats.line_checks} line checks` : reason ?? result.summary}`);
  process.exitCode = finish(out, result);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
