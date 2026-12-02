# Drawing a plate for the almanac

Read the item for your folio. Sketch its subject in two tones, then follow one row and one column through the drawing. A gap between a bell and its frame, the white inside a kettle handle, or daylight under an engine gives the solver something to discover in both directions.

| Open commission | Grid | Different patterns on each axis | Lines with separated runs | Different ordered clues | Minimum picture distance | Points | Estimated effort |
|---|---|---:|---:|---:|---:|---:|---|
| Starter | 10 × 10 | 5 | 7 | 8 | 10% | 1 | 8 minutes · light |
| Standard | 15 × 15 | 6 | 10 | 12 | 13% | 3 | 20 minutes · standard |
| Showcase | 20 × 20 | 9 | 16 | 16 | 16% | 6 | 40 minutes · heavy |

**Patterns** measure the outline and the placement of detail. Count distinct complete rows and distinct complete columns separately. **Lines with separated runs** count every row or column containing two or more groups of ink once. **Ordered clues** measure how many different instructions the player reads across the two axes together. A row of `##..#` and a column of `.##.#` have different placements and the same clue, (2, 1). Reversing those run lengths gives another clue.

**Picture distance** measures the area of the page where the ink must change. Each supported grid fits a 60 × 60 lattice exactly. The checker compares all 3,600 squares after each rotation, reflection and ink inversion, and takes the smallest difference. The minimum number of changed squares is 360, 468 or 576 for the three tiers. Both the candidate and each current neighbour set a minimum, and the larger applies. Archived neighbours contribute the old 5% minimum. The format guide’s staircase is a permanent reference. Four previously published worked examples are also reserved: Bell Buoy, First Boil, The Station Pilot and Running Before the Wind. Their exact drawings, including turns, reflections, ink inversion and uniform pixel enlargement, are ineligible for any commission. Moving one pixel of an enlarged picture changes very little of its area.

The assigned base item sets the limits. Every line must contain ink, and 30–70% of the grid must be filled. The original exact-copy check includes pixel enlargement and the original same-size check still rejects distances below 5%. At most 40 lines of 20 cells are measured. Each normalized comparison takes at most 16 × 3,600 cell comparisons per reference, over the 233 possible folios and the format example. The uniqueness proof has its own ceiling of 100,000 line evaluations. Each file fits in 4,096 bytes. Line deductions or a completed branching proof can establish uniqueness.

## Study the drawings

Play the three founding plates to see how gaps, runs and negative space work at each size. The open sampler folios pair a nature or workshop cut with a woven border. Their marginal illustrations show details at two scales. Read each folio for its ink range and minimum line variety.

Run the local check against your own drawing at its assigned path.

```sh
node tools/desk-check/local.mjs pictures/n014.json
npm test
```

CI reads item limits, reference pictures and the historical record from the trusted base checkout. The registry can apply the original admission criteria to the exact archived file, matched by ID and SHA-256. Every new submission faces the current check. Local practice against today’s collection can encounter a nearer neighbour than the fixed teaching tests. [Historical records](../desk/legacy.json) · [Picture format](FORMAT.md)

**Your name beside a hidden picture puzzle**  
The almanac shows your public handle beside the accepted nonogram that players uncover square by square. The credit stays with the puzzle in the collection and appears on your contributor page.
