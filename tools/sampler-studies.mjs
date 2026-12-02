// A printer's specimen book. Each cut is paired with a different woven band.
// The marginal illustrations are detail sketches drawn on paper, independent of the puzzles.
import { SAMPLER_IDS } from './desk-check/nonogram.mjs';
import { buildItem, tiers } from './desk-check/make-items.mjs';

const cuts = [
  ['Acorn', 'Hang a nut beneath a broad cap and pinch its base to a point.', 'M5 14q4-6 12-2l2 3q-7-3-14 1z M12 10l2-4 2 1-2 4'],
  ['Tulip', 'Open the tulip into a cup of pointed petals above a straight stem.', 'M7 9l4 4 3-5 3 5 3-3q-1 10-7 10T7 9z'],
  ['Moth', 'Spread two wings around the upright body of a resting moth.', 'M8 18q-3-8-1-10 8 3 10 12 M9 12l3 4m-1-3 2 1'],
  ['Pear', 'Let a narrow neck swell into the rounded base of a pear.', 'M9 17q4-4 4-8l3 1q-1 6 3 9 M13 8q-3-5-6-3 2 4 6 3'],
  ['Fir', 'Stack pointed boughs above the bare foot of a fir tree.', 'M6 17l8-9-1 5 5-3-4 7 4-1'],
  ['Minnow', 'Give a minnow a deep belly and a fork in its tail.', 'M8 12l9-4-3 6 4 5-10-3 M10 13l4-2m-4 4 4 2'],
  ['Feather', 'Taper the feather to a tip and leave a break between the barbs.', 'M7 18l11-9m-8 6 1-6m2 4 1-4m-2 6 6-1'],
  ['Teapot', 'Give the pot a rising spout and leave paper inside its loop handle.', 'M8 10q11-4 10 4-1 5-9 6 M9 12q7-3 6 1 0 3-5 4'],
  ['Key', 'Join an open key bow to a shaft with an uneven toothed bit.', 'M7 18l8-9 4 3-2 3-2-1-1 3-2-1-3 4z'],
  ['Thimble', 'Set a domed thimble on its open rim and suggest the dents in its side.', 'M7 17q1-10 6-10t6 9 M10 12l1 1m3-3 1 1m0 2 1 1'],
  ['Lantern', 'Suspend a lantern by a hoop and cut a pale pane into its housing.', 'M8 13q0-10 6-8 4 2 2 8 M7 14l12-1 1 3H6z'],
  ['Mushroom', 'Balance a wide mushroom cap on a short stalk with a flared foot.', 'M5 15q5-11 15-3-6-2-15 3z M9 15l1 2m2-3 1 3m2-4 2 3'],
  ['Songbird', 'Give the small bird a pointed beak and a tail that lifts clear of its perch.', 'M8 18q1-12 8-9l4 3-5 1 M14 11h1'],
  ['Spade', 'Carve daylight into the grip above a shaft and pointed spade blade.', 'M7 7h12q-1 8-6 8T7 7z M13 15v5'],
  ['Poppy', 'Set a dark centre between the lobes of a poppy on a slender stem.', 'M8 15q-5-7 2-8l4 4q4-8 7-2l-4 7 M13 13l2 1'],
  ['Butterfly', 'Fan the large upper wings above the smaller lobes of a butterfly.', 'M8 17q-8-13 0-10 6 3 8 12 M7 10q3 1 4 4'],
  ['Snail', 'Carry a round shell above a creeping foot and two raised feelers.', 'M6 17q-1-9 7-10 8 1 6 9-2 5-7 2-4-3-1-6 4-2 5 2'],
  ['Pitcher', 'Give the pitcher a narrow lip, a hollow handle and a generous belly.', 'M6 10l10-3-2 5q7-4 6 2-1 4-5 5 M7 11l3 3'],
  ['Candle', 'Balance a pointed flame over the squared shoulder of a wax candle.', 'M13 5q1 5 4 8-1 5-5 4-5-3 1-12z M8 19q3-2 5 0'],
  ['Boot', 'Turn the toe of a boot out from a tall cuff and cut a step for the heel.', 'M7 8l10-1 1 3-11 1z M9 12l1 6m4-6-1 4'],
];

const bands = [
  ['stair braid', 'Build a second register of interlocking steps. Offset the landings so their corners read in sequence.', 'M3 5h4V3h4V1h4'],
  ['window band', 'Weave a band of open panes. Vary the uprights so the openings form their own rhythm.', 'M3 2h12v4H3z M8 2v4'],
  ['sawtooth', 'Set a row of saw teeth along the other register. Let paper reach between their sloping sides.', 'M2 6l4-5 1 4 4-4 1 4 4-4'],
  ['pebble course', 'Bed separate pebbles along one margin. Shift the spaces between stones from one course to the next.', 'M2 5q0-4 4-3t1 4H3z M10 4q1-4 5-2t-2 3z'],
  ['river bend', 'Turn a winding ribbon across the second register. Keep a bank of white alongside its bend.', 'M1 4q4-4 8-1t7-1 M2 6q3-3 7-1'],
  ['rail fence', 'Cross the length of the other panel with a rail and interrupt the skyline with upright posts.', 'M2 3h14 M4 1v5m5-5v5m5-4v4'],
  ['pennant fringe', 'Hang a fringe of pointed pennants from a common heading. Vary the drops along its length.', 'M2 1h14 M3 1l2 5 2-5m2 0 3 3 2-3'],
  ['seed stitch', 'Scatter short woven dashes across the other register. Stagger the stitches on successive lines.', 'M2 2h3m3 0h4m-8 3h3m4 0h4'],
  ['arch course', 'Raise a sequence of archways in the border. Leave an opening beneath each crown.', 'M2 6q0-8 6-4l1 4q0-7 6-4l1 4'],
  ['reed bed', 'Gather reeds of uneven height along the second register. Keep small channels of white between stems.', 'M3 6V2m4 4V1m4 5V3m3 3V1'],
];

function subject(id) {
  const i = SAMPLER_IDS.indexOf(id);
  if (i < 0) throw new Error('Unknown sampler folio');
  return { i, cut: Math.floor(i / bands.length), band: i % bands.length };
}

export function samplerItem(id) {
  const { i, cut, band } = subject(id);
  const [name, sketch] = cuts[cut];
  const [border, weaving] = bands[band];
  const base = tiers[i % tiers.length];
  const level = { ...base, patterns: base.patterns + band % 2,
    splitLines: base.splitLines + Math.floor(band / 2), clueKinds: base.clueKinds + cut % 3 };
  const title = name + ' with ' + border;
  // Reserve more paper in the smaller woodcuts. The border and the subject
  // each need visible gaps even when the plate is viewed at thumbnail size.
  const lower = [30, 31, 35][i % tiers.length] + cut % 5;
  const upper = [41, 45, 45][i % tiers.length] + Math.floor(cut / 5);
  const item = buildItem(id, title, sketch + ' ' + weaving, level, lower, upper);
  item.brief += '\n\nThe book credits the accepted plate to its contributor. Pictures carry the CC BY 4.0 licence.';
  return item;
}

export function samplerStudy(id) {
  const { cut, band } = subject(id);
  // Two separate marginal details, in different media and at different scales.
  return '<g id="study"><path fill="#eee3cf" d="M2 3h24v18H2z"/>' +
    '<path fill="none" stroke="#394e4a" stroke-width="1.1" stroke-linejoin="round" d="' + cuts[cut][2] + '"/>' +
    '<path fill="none" stroke="#9b603e" stroke-width="1.2" transform="translate(10 22)" d="' + bands[band][2] + '"/></g>';
}

