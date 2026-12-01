#!/usr/bin/env node
import { makeThumbs } from '../make-thumbs.mjs';
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Publish an index from accepted picture files. Attribution comes from the
// newest adding commit in topological order, including remove/re-add cases.
// Only the desk App's commits may supply a Builder: ~name attribution.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPicture, isArchived, readLegacy, IDS, loadSpec, pictureReference, readPictureText } from '../desk-check/nonogram.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

export function buildPicturesIndex(entries) {
  const pictures = [];
  const skipped = [];
  const existing = [];
  for (const { file, text, spec, seedPreview, archived = false, ...credit } of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = file.replace(/\.json$/, '');
    const result = checkPicture(text, { expectedId: id, spec, existing, archived });
    if (!result.ok) {
      skipped.push({ file, reason: result.errors[0] });
      continue;
    }
    const picture = JSON.parse(text);
    existing.push(pictureReference(file, picture.rows, archived ? 5 : spec.quality.distance));
    const { size, filled, line_logic } = result.stats;
    pictures.push({
      ...picture, author: authorFrom(credit) ?? (seedPreview ? 'Loopfunder' : 'unknown'),
      size, filled, line_logic,
    });
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-pictures-index.mjs', pictures }, skipped };
}

export function addedBy(file, cwd = ROOT) {
  return addedCredit("pictures/" + file, cwd);
}

// Only a checked picture fills a commission. A removed founding plate stays reserved.
export function illustrateIndex(index, items, reserved) {
  const byId = new Map(items.map(item => [item.item_id, item]));
  const filled = new Set(index.pictures.map(picture => picture.id));
  return {
    ...index,
    pictures: index.pictures.map(picture => ({
      ...picture, tier: byId.get(picture.id).detail.tier, preview: `thumbs/${picture.id}.svg`,
    })),
    openSlots: items.filter(item => !filled.has(item.item_id) && !reserved.includes(item.item_id)),
  };
}

export function main() {
  const dir = join(ROOT, 'pictures');
  const specs = join(ROOT, 'desk/items');
  const legacy = readLegacy(specs);
  const entries = [];
  const hasHistory = existsSync(join(ROOT, '.git'));
  for (const [index, id] of IDS.entries()) {
    const file = `${id}.json`;
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    const text = readPictureText(path);
    entries.push({
      file, text, archived: isArchived(legacy, id, text), spec: loadSpec(specs, id), seedPreview: !hasHistory && index < 3, ...(hasHistory ? addedBy(file) : {}),
    });
  }
  const { index, skipped } = buildPicturesIndex(entries);
  if (skipped.length) {
    for (const item of skipped) console.error(`Invalid picture ${item.file}: ${item.reason}`);
    process.exitCode = 1;
    return;
  }
  const items = IDS.map(id => JSON.parse(readFileSync(join(specs, id + '.json'), 'utf8')));
  const { seedIds } = JSON.parse(readFileSync(join(ROOT, 'desk/kit.json'), 'utf8'));
  const illustrated = illustrateIndex(index, items, seedIds);
  makeThumbs({ check: process.argv.includes('--check') });
  const next = `${JSON.stringify(illustrated, null, 2)}\n`;
  const target = join(dir, 'index.json');
  const prev = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (process.argv.includes('--check')) {
    if (prev !== next) {
      console.error('pictures/index.json is out of date');
      process.exitCode = 1;
    }
    return;
  }
  if (prev !== next) writeFileSync(target, next);
  console.log(`pictures/index.json: ${index.pictures.length} pictures`);
}
