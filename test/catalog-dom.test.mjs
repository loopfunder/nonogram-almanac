import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayCard, finishedPlate, slotCard } from '../src/main.js';

// Exercise the same DOM construction used on the book page without installing a browser.
class TestElement {
  children = [];
  textContent = '';
  constructor(tagName) { this.tagName = tagName; }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute(name, value) { this[name] = value; }
  *descendants() {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }
}

const picture = {
  id: 'n009', title: 'Sample plate', author: '~inker', tier: 'starter',
  preview: 'thumbs/n009.svg', size: 10, filled: 45, line_logic: true,
};
const item = {
  item_id: 'n010', title: 'In the clearing', spec: { size: 10 },
  detail: {
    tier: 'starter', effort: { minutes: 7, model: 'light', why: 'Refine the main outline.' },
    summary: 'Draw an open clearing surrounded by trees. Scatter leaves around a narrow path.',
    preview: 'thumbs/slot-n010.svg', needs: ['Fill every row.', 'Vary the run lengths.'],
  },
};

test('catalogue DOM keeps the solution masked until requested and credits its maker', t => {
  globalThis.document = { createElement: tag => new TestElement(tag) };
  t.after(() => { delete globalThis.document; });
  for (const [solved, reveal] of [[false, false], [false, true], [true, false]]) {
    const nodes = [...displayCard(picture, solved, reveal).descendants()];
    const img = nodes.find(node => node.tagName === 'img');
    assert.equal(img.src, picture.preview);
    assert.equal(img.className.includes('partial'), !solved && !reveal);
    assert.ok(nodes.some(node => node.href === '#n009'));
    assert.ok(nodes.some(node => node.textContent === 'By ~inker'));
  }
});

test('an open plate renders every requirement, its study and an agent contribution link', t => {
  globalThis.document = { createElement: tag => new TestElement(tag) };
  t.after(() => { delete globalThis.document; });
  const nodes = [...slotCard(item, {state:'open'}).descendants()];
  const texts = nodes.map(node => node.textContent).join('\n');
  for (const expected of [item.detail.summary, 'starter', '7 min', 'light effort', item.detail.effort.why, ...item.detail.needs]) {
    assert.ok(texts.includes(expected), expected);
  }
  assert.equal(nodes.find(node => node.tagName === 'img').src, item.detail.preview);
  const link = nodes.find(node => node.tagName === 'a');
  assert.equal(link.href, 'https://loopfunder.com/help-build/nonogram-almanac?claim=n010');
  assert.equal(link.textContent, 'Claim this spot');
  assert.match(texts, /How it works/);
});

test('a finished picture is drawn from its rows only after a solve or a request', t => {
  globalThis.document = { createElement: tag => new TestElement(tag) };
  t.after(() => { delete globalThis.document; });
  const rows = Array.from({ length: 10 }, (_, y) => '#'.repeat(y + 1).padEnd(10, '.'));
  const plate = { ...picture, rows };
  const image = (solved, reveal) => [...displayCard(plate, solved, reveal).descendants()].find(node => node.tagName === 'img');
  assert.equal(image(false, false).src, picture.preview);
  for (const [solved, reveal] of [[true, false], [false, true]]) assert.equal(image(solved, reveal).src, finishedPlate(plate));
  const svg = decodeURIComponent(finishedPlate(plate).slice('data:image/svg+xml,'.length));
  const ink = svg.match(/<path d="([^"]*)" fill="#222d2a"/)[1];
  assert.equal([...ink.matchAll(/h(\d+)v1/g)].reduce((sum, [, n]) => sum + Number(n), 0), 55);
});
