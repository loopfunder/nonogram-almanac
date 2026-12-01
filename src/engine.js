export function puzzleClues(rows) {
  const runs = (line) => line.split(/\.+/).filter(Boolean).map((run) => run.length);
  return {
    rows: rows.map(runs),
    columns: [...rows[0]].map((_, c) => runs(rows.map((row) => row[c]).join(''))),
  };
}

// Marks are 0 for unmarked, 1 for filled, 2 for crossed-out.
export function setMark(marks, index, mode) {
  const previous = marks[index];
  marks[index] = previous === mode ? 0 : mode;
  return previous;
}

export function matchesClues(marks, clues) {
  const width = clues.columns.length;
  const bitmap = clues.rows.map((_, r) =>
    Array.from(marks.subarray(r * width, (r + 1) * width), (mark) => mark === 1 ? '#' : '.').join(''));
  return JSON.stringify(puzzleClues(bitmap)) === JSON.stringify(clues);
}

export function navigateCell(index, size, key) {
  const row = Math.floor(index / size);
  const col = index % size;
  if (key === 'ArrowUp') return row > 0 ? index - size : index;
  if (key === 'ArrowDown') return row + 1 < size ? index + size : index;
  if (key === 'ArrowLeft') return col > 0 ? index - 1 : index;
  if (key === 'ArrowRight') return col + 1 < size ? index + 1 : index;
  return null;
}

export function describePicture(rows) {
  const description = rows.map((row, r) => {
    const groups = Array.from(row.matchAll(/#+/g), (match) => {
      const start = match.index + 1;
      return match[0].length === 1 ? String(start) : `${start} to ${match.index + match[0].length}`;
    });
    return `Row ${r + 1}, ${groups.length ? `filled columns ${groups.join(', ')}` : 'no filled cells'}.`;
  });
  return `${rows.length} rows, read from top to bottom. ${description.join(' ')}`;
}
