# Hardening complete

- The checker rejects same-size pictures with fewer than 5% differing cells in the closest of all sixteen turns, mirrors, and color inversions. The rejection names the merged file.
- Each axis must have at least three, four, or five distinct full line patterns for 10×10, 15×15, or 20×20 grids, respectively.
- Regression tests reject the reported sailboat edits and crossing bands. All three seeds and all 30 existing witnesses passed against the other 32 pictures. The publication index freshness check passed.
- `NONOGRAM_NO_GIT=1 npm test` exited 0 with 86 passed, 13 Git-dependent skips, and 0 failures. No Git commands ran.

See [the format rules](docs/FORMAT.md#what-the-checker-proves) and [the launch record](LAUNCH.md#hardening-after-the-attack) for the rationale and remaining human review.
