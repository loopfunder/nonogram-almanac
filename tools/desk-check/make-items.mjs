#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IDS } from './nonogram.mjs';

const itemsDir = new URL('../../desk/items/', import.meta.url);
const tiers = [
  { title: 'A warm-up', size: 10, points: 10 },
  { title: 'A full-page picture', size: 15, points: 20 },
  { title: 'A large-format picture', size: 20, points: 30 },
];

export function buildAllItems() {
  return IDS.map((id, index) => {
    const { title, size, points } = tiers[index < 3 ? index : Math.floor((index - 3) / 10)];
    const slot = `pictures/${id}.json`;
    const command = `node tools/desk-check/local.mjs ${slot}`;
    const spec = { size, min_filled_pct: 30, max_filled_pct: 70, no_empty_lines: true };
    const brief = [
      `Draw an original ${size}-by-${size} picture for the Nonogram Almanac. Save one file at ${slot} and title your pull request ${id}.`,
      'Read docs/FORMAT.md. Create a JSON object with id, title, rows and an optional note. Use # for ink and . for paper. Fill 30 to 70 percent of the cells and put ink in every row and column.',
      size === 10
        ? 'For a quick start, draw a skyline with a continuous baseline and a tallest point on the top row. Simpler outlines make it easier to get unambiguous clues.'
        : 'Start with a recognizable silhouette. If the clues are ambiguous, join or extend runs near the places where the outline repeats.',
      `Run ${command} before submitting.`,
    ].join('\n\n');
    const acceptance = `One new UTF-8 JSON file of at most 4,096 bytes in the assigned slot. The grid fits the item spec, has exactly one solution from its row and column clues, and differs from every merged picture under turns, mirrors and ink inversion. The local check prints ACCEPTED.`;
    return { item_id: id, title, brief, acceptance, slot_path: slot, check_kind: 'auto', points, depends_on: [], spec };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(itemsDir, { recursive: true });
  const items = buildAllItems();
  for (const item of items) {
    writeFileSync(new URL(`${item.item_id}.json`, itemsDir), `${JSON.stringify(item, null, 2)}\n`);
  }
  console.log(`Wrote ${items.length} items to desk/items/`);
}
