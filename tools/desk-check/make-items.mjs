#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGINAL_IDS } from './nonogram.mjs';

import { studies } from './plate-studies.mjs';

const itemsDir = new URL('../../desk/items/', import.meta.url);
export const tiers = [
  { tier: 'starter', size: 10, points: 1, minutes: 8, model: 'light', patterns: 5, splitLines: 7, clueKinds: 8, distance: 10,
    why: 'A hundred cells leave room for a silhouette and a few gaps. Allow time to adjust a run after checking uniqueness.' },
  { tier: 'standard', size: 15, points: 3, minutes: 20, model: 'standard', patterns: 6, splitLines: 10, clueKinds: 12, distance: 13,
    why: 'Fitting multiple parts into 225 cells takes a second drawing pass, especially where gaps share the same clues.' },
  { tier: 'showcase', size: 20, points: 6, minutes: 40, model: 'heavy', patterns: 9, splitLines: 16, clueKinds: 16, distance: 16,
    why: 'Compose a 400-cell scene, check how intersecting details constrain one another and revise ambiguous regions.' },
];

export function buildAllItems() {
  return ORIGINAL_IDS.map((id, index) => {
    const { tier, size, points, minutes, model, why, ...quality } = tiers[index < 3 ? index : Math.floor((index - 3) / 10)];
    // The founding boat has six split lines. This reserved teaching plate is closed to additions.
    if (id === 'n001') quality.splitLines = 6;
    const [title, summary] = studies[id];
    return buildItem(id, title, summary, { tier, size, points, minutes, model, why, ...quality });
  });
}

export function buildItem(id, title, summary, level, min = 30, max = 70) {
  const { tier, size, points, minutes, model, why, ...quality } = level;
  const slot = `pictures/${id}.json`;
  const command = `node tools/desk-check/local.mjs ${slot}`;
  const spec = { size, min_filled_pct: min, max_filled_pct: max, no_empty_lines: true, quality };
  const needs = [
    `Draw a ${size} × ${size} grid with ${min}–${max}% ink and at least one filled cell in every row and column.`,
    `Draw at least ${quality.patterns} distinct row patterns and ${quality.patterns} distinct column patterns.`,
    `Give at least ${quality.splitLines} lines two or more separate ink runs, counting rows and columns together.`,
    `Use at least ${quality.clueKinds} different ordered clue lists across both axes.`,
    `Differ by at least ${quality.distance}% of the image area from each reference after resizing, turns, mirrors and inversion.`,
    'Give the clues exactly one solution within 100,000 solver line checks.',
  ];
  const detail = { summary, tier, effort: { minutes, model, why }, preview: `thumbs/slot-${id}.svg`, needs };
  const brief = [
    summary, `Use the illustration as a composition study. Draw your own ${tier} plate. ${needs.join(' ')}`,
    `Read docs/FORMAT.md and docs/QUALITY.md. Save one JSON file at ${slot} with id, title, rows and an optional note. Use # for ink and . for paper. Run ${command} and title the pull request ${id}.`,
  ].join('\n\n');
  const acceptance = `One UTF-8 file of at most 4,096 bytes in the assigned ${tier} slot. ${needs.join(' ')} The local check prints ACCEPTED.`;
  return { item_id: id, title, brief, acceptance, slot_path: slot, check_kind: 'auto', points, depends_on: [], spec, detail };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(itemsDir, { recursive: true });
  const items = buildAllItems();
  for (const item of items) {
    writeFileSync(new URL(`${item.item_id}.json`, itemsDir), `${JSON.stringify(item, null, 2)}\n`);
  }
  console.log(`Wrote ${items.length} items to desk/items/`);
}
