// Exact, deterministic nonogram solver. The only input is the clues.
export const MAX_SIZE = 20;
export const MAX_LINE_CHECKS = 100_000;

const EMPTY = 1;
const FILLED = 2;
const UNKNOWN = EMPTY | FILLED;

function runs(line) {
  const clues = [];
  let length = 0;
  for (const cell of line) {
    if (cell === '#') length++;
    else if (length) {
      clues.push(length);
      length = 0;
    }
  }
  if (length) clues.push(length);
  return clues;
}

export function deriveClues(bitmap) {
  const columns = Array(bitmap[0].length).fill('');
  for (const row of bitmap) {
    for (let c = 0; c < columns.length; c++) columns[c] += row[c];
  }
  return { rows: bitmap.map(runs), columns: columns.map(runs) };
}

// States are offsets in the shortest legal line (runs separated by one dot).
// Extra dots can loop before each run and after the last. A dot used as a
// mandatory separator has its own edge, with no loop at that source state.
function compile(clues, length, start, stride) {
  let state = 0;
  let fills = 0;
  let gaps = 0;
  let loops = 0;
  for (const run of clues) {
    if (state) {
      gaps |= 1 << state;
      state++;
    }
    loops |= 1 << state;
    for (let i = 0; i < run; i++) {
      fills |= 1 << state;
      state++;
    }
  }
  return { fills, gaps, loops: loops | (1 << state), accept: 1 << state, length, start, stride };
}

// Reachability forward from the initial state and backward from acceptance.
// A value is possible iff its edge joins a forward state to a backward state.
function solveLine(grid, line, forward) {
  const { fills, gaps, loops, accept, length, start, stride } = line;
  forward[0] = 1;
  for (let i = 0, at = start; i < length; i++, at += stride) {
    const states = forward[i];
    const cell = grid[at];
    const empty = cell & EMPTY ? ((states & gaps) << 1) | (states & loops) : 0;
    const filled = cell & FILLED ? (states & fills) << 1 : 0;
    forward[i + 1] = empty | filled;
  }
  if (!(forward[length] & accept)) return -1;

  let suffix = accept;
  let changed = 0;
  for (let i = length - 1, at = start + i * stride; i >= 0; i--, at -= stride) {
    const cell = grid[at];
    const empty = cell & EMPTY ? ((suffix >>> 1) & gaps) | (suffix & loops) : 0;
    const filled = cell & FILLED ? (suffix >>> 1) & fills : 0;
    const states = forward[i];
    const possible = (states & empty ? EMPTY : 0) | (states & filled ? FILLED : 0);
    if (possible !== cell) {
      grid[at] = possible;
      changed++;
    }
    suffix = empty | filled;
  }
  return changed;
}

// Enumeration is capped at two solutions. A null result means an incomplete
// proof, even if one solution has been seen. Inputs come from a bounded bitmap.
export function countSolutions(clues, { maxLineChecks = MAX_LINE_CHECKS } = {}) {
  const height = clues.rows.length;
  const width = clues.columns.length;
  const size = height * width;
  const lines = [
    ...clues.rows.map((runs, r) => compile(runs, width, r * width, 1)),
    ...clues.columns.map((runs, c) => compile(runs, height, c, width)),
  ];
  const forward = new Uint32Array(MAX_SIZE + 1);
  let lineChecks = 0;
  let solutions = 0;
  let lineLogic = true;
  // Each descent fixes an unknown cell. DFS holds at most size + 1 grids.
  const stack = [new Uint8Array(size).fill(UNKNOWN)];
  const limit = Number.isSafeInteger(maxLineChecks) && maxLineChecks >= 0
    ? Math.min(maxLineChecks, MAX_LINE_CHECKS) : 0;
  while (stack.length && solutions < 2) {
    const grid = stack.pop();
    let changed;
    do {
      changed = 0;
      for (const line of lines) {
        if (lineChecks >= limit) return { solutions: null, lineLogic: false, lineChecks };
        lineChecks++;
        const result = solveLine(grid, line, forward);
        if (result === -1) {
          changed = -1;
          break;
        }
        changed += result;
      }
    } while (changed > 0); // Each positive sweep fixes at least one cell.
    if (changed === -1) continue;

    const cell = grid.indexOf(UNKNOWN);
    if (cell === -1) {
      solutions++;
      continue;
    }
    lineLogic = false;
    const other = grid.slice();
    other[cell] = FILLED;
    grid[cell] = EMPTY;
    stack.push(other, grid);
  }
  return { solutions, lineLogic, lineChecks };
}
