#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commissionedItems, parsePicture, readPictureText } from './desk-check/nonogram.mjs';
import { samplerStudy } from './sampler-studies.mjs';
import { studies } from './desk-check/plate-studies.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const xml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function inkPath(rows) {
  return rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map(match =>
    `M${match.index} ${y}h${match[0].length}v1h-${match[0].length}z`
  )).join('');
}

// A public preview never shows a finished picture: a built plate's thumbnail is a
// partial study that inks only the squares in the corner the book's cards keep
// visible (the same top-left triangle as `.plate-image.partial`). The finished
// picture appears only after a solve or when a reader asks for it.
export const keptCell = (x, y, size) => (x + 0.5) / size + (y + 0.5) / (0.85 * size) < 1;

export function studyRows(rows) {
  const size = rows.length;
  return rows.map((row, y) => [...row].map((cell, x) => cell === '#' && keptCell(x, y, size) ? '#' : '.').join(''));
}

export function renderThumb(item, picture) {
  const { item_id: id, spec: { size }, detail: { tier } } = item;
  const name = item.title;
  const study = studies[id]?.[2];
  const title = picture ? `${picture.title} · partial study` : `Study for ${name}`;
  const art = picture
    ? `<path d="${inkPath(studyRows(picture.rows))}" fill="#222d2a" shape-rendering="crispEdges"/>`
    : study ? `<path d="${study}" fill="#788a82" fill-rule="evenodd"/>` : samplerStudy(id);
  const units = picture ? size : 32;
  const scale = 120 / units;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 152" width="160" height="152" role="img">
<title>${xml(title)} · plate ${id.slice(1)}</title>
<defs><pattern id="grid" width="${120 / size}" height="${120 / size}" patternUnits="userSpaceOnUse"><path d="M0 ${120 / size}V0H${120 / size}" fill="none" stroke="#d2cdc0" stroke-width=".7"/></pattern></defs>
<rect width="160" height="152" fill="#f8f4e8"/>
<g transform="translate(20 6)"><rect width="120" height="120" fill="url(#grid)" stroke="#c4c3b6"/>
<g transform="scale(${scale})">${art}</g></g>
<path d="M8 132h144" stroke="#bfbcae"/>
<g fill="#324641" font-family="monospace" font-size="9"><text x="8" y="145">PL. ${id.slice(1)}</text><text text-anchor="end" x="152" y="145">${tier.toUpperCase()} · ${size}×${size}</text></g>
</svg>\n`;
}

// Reuse the same commissioning URL after a slot fills. Only retire a generated
// accepted-plate filename when that exact numbered slot has reopened.
export function makeThumbs({ root = ROOT, check = false } = {}) {
  const directory = join(root, 'thumbs');
  if (!check) mkdirSync(directory, { recursive: true });
  const save = (name, svg) => {
    if (Buffer.byteLength(svg) >= 20000) throw new Error(`thumbnail exceeds size limit: ${name}`);
    const target = join(directory, name);
    if (existsSync(target) && readFileSync(target, 'utf8') === svg) return;
    if (check) throw new Error(`thumbnail is missing or out of date: ${name}`);
    writeFileSync(target, svg);
  };
  for (const item of commissionedItems(join(root, 'desk/items'))) {
    const id = item.item_id;
    const path = join(root, 'pictures', id + '.json');
    const picture = existsSync(path) ? parsePicture(readPictureText(path), id, item.spec.size).picture : null;
    const svg = renderThumb(item, picture);
    save(`slot-${id}.svg`, svg);
    const name = id + '.svg';
    if (picture) save(name, svg);
    else if (existsSync(join(directory, name))) {
      if (check) throw new Error(`thumbnail belongs to a reopened slot: ${name}`);
      unlinkSync(join(directory, name));
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  makeThumbs({ check: process.argv.includes('--check') });
}
