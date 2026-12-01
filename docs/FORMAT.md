# Picture format

A contribution is one UTF-8 JSON file, `pictures/n###.json`, containing an original black-and-white bitmap. The file is the finished picture. The checker derives the clues, and the player uses them to hide the finished picture until the visitor solves it.

Find your slot in `desk/items/`. Use its exact `slot_path`, match the ID in the file and pull request title, and add only that file. `n001` through `n003` already belong to the book's first three pictures.

## Complete example

This example fits the 10 by 10 grid rules for `n004`. Use it to learn the format, then draw your own picture for your slot.

```json
{
  "id": "n004",
  "title": "Sand steps",
  "note": "A slope of dark steps descends from left to right.",
  "rows": [
    "##########",
    "#########.",
    "########..",
    "#######...",
    "######....",
    "#####.....",
    "####......",
    "###.......",
    "##........",
    "#........."
  ]
}
```

| Field | Meaning |
| --- | --- |
| `id` | Required string, exactly the lowercase slot ID `n001` through `n033`. It matches the file name without `.json`. |
| `title` | Required plain text, 1–60 Unicode code points. It appears before play. |
| `note` | Optional plain text, 1–200 Unicode code points when supplied. The player shows it after the reveal. A short description of the picture works well. |
| `rows` | Required array of strings. Supply exactly the number of rows in the item spec, with the same number of characters in each row. `#` means filled and `.` means empty. Start at the top left. |

The document must contain one object and no other fields. Use regular UTF-8 without a byte order mark or NUL bytes. The maximum size is 4,096 bytes, including whitespace. Duplicate keys, trailing data, comments, trailing commas, non-finite numbers, and keys named `__proto__`, `constructor` or `prototype` are rejected. JSON nesting may be at most two levels deep, counting the top object as the first level.

Plain text may contain Unicode letters, combining marks, and numbers, ordinary spaces, and these punctuation marks:

```text
. , ! ? & + ( ) ' ’ “ ” " – — -
```

Use at least one letter or number in each text field. Leading and trailing spaces, invisible or control characters, and dots immediately between letters or numbers are rejected. A combining mark attached to the letter before a dot counts as part of that letter. Use spaced words and sentences. Clues, author names, asset paths, or solver settings have no fields in this format.

## What the checker proves

1. **It fits the assigned item.** The base branch's `spec` sets `size`, `min_filled_pct`, `max_filled_pct`, and `no_empty_lines`. Every current item requires 30–70% ink, inclusive, and at least one filled cell in every row and every column. Filled-cell counts are 30–70 for 10×10, 68–157 for 15×15, and 120–280 for 20×20. The check uses integer comparisons with no rounding of the percentage.
2. **It differs enough from every merged picture.** The checker compares pixels, ignoring ID, title, note, and JSON formatting. It considers four rotations (0°, 90°, 180°, 270°), each with and without a mirror reflection. It compares each of these eight orientations with and without color inversion, which swaps every `#` and `.`. For an exact copy check, each grid is reduced to the smallest square grid that reproduces it by repeating every pixel as an equally sized square block. A match in any of the 16 forms is a copy, including exact pixel enlargements across tiers.

   For pictures with the same original dimensions, the checker also counts the cells that differ in each of the 16 forms on the full-size grids. It divides the smallest count by the total number of cells. A share below **5%** is too close, and the rejection names the merged file and gives the differing cell count. The checker uses exact integer comparisons. The minimum allowed counts are **5 of 100**, **12 of 225**, and **20 of 400**. This cutoff catches minor pixel edits like the one-cell sailboat changes while keeping all three seeds and all thirty tier witnesses distinct enough to pass. Translations and other non-exact resizing still need visual review.
3. **The grid varies in both directions.** Count the distinct full `#`/`.` strings among the rows, then do the same among the columns. Identical lines on the same axis count once. Each count must be at least the grid size divided by four and rounded up, giving a minimum of **3** on each axis at 10×10, **4** at 15×15, and **5** at 20×20. Two solid crossing bands yield only two patterns per axis. Requiring variety in both directions screens out that kind of repeated shape at every tier and still allows clear, uniquely solvable silhouettes.
4. **The clues have exactly one solution.** Each clue lists the lengths of consecutive filled runs, left to right for rows and top to bottom for columns. For example, `##.###....` gives `2, 3`. Adjacent runs have at least one empty cell between them. The solver starts with every cell unknown. It computes every value that can match each line, propagates forced cells, and explores both choices at an unresolved cell when needed. A second solution rejects the picture. If 100,000 line evaluations are used before the proof finishes, the checker reports “too large to verify.” Try lengthening clear runs or simplifying the places where several interrupted runs cross.

**Line logic** in the output means line deductions alone solved the clues. **Search proof** means the checker needed to branch to prove uniqueness. These describe the proof method. Both are accepted at all tiers, and grid size is the tier's only difficulty requirement.

## Check your file

From the project root with Node 22, put your draft at the assigned path and run:

```sh
node tools/desk-check/local.mjs pictures/n004.json
```

An accepted draft prints a line like `ACCEPTED: n004 (10 x 10, 55 filled, line logic)`. A rejected draft prints the first rule to fix. Local checks compare the other pictures in your checkout. A pull request uses only the item specs and pictures already in the trusted base checkout, and checks the one-file change and title as well. The gate ignores surrounding whitespace when comparing the pull request title with the slot ID.

## Make a good reveal

Start with a strong outline and give the finished image a few distinctive details. Make the outline fill the available frame naturally, with ink reaching every row and column. A quick first picture is a skyline with peaks of several heights, a solid bottom row, and a peak that reaches the top. If each column is one run, the full bottom row anchors all of them, which makes the clues easy to verify. Try other shapes once you have a working grid. If the checker finds ambiguity, change a pixel near two similar edges or join a broken run and check again. Use the note to describe the image in words for someone who cannot see the reveal.
