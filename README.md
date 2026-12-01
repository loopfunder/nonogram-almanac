# Nonogram Almanac

A community book of black-and-white pixel pictures. Read the numbers at the edge of a grid, fill the squares that match, and reveal the picture. Every grid has exactly one solution.

The first edition opens with three pictures and has 30 slots for contributors. Each contribution adds one JSON file in one pull request. The browser shows the full book, credits each contributor, and opens individual pages at links such as `#n001`.

## Play locally

Use Node 22 or newer and any static HTTP server. There are no dependencies or frontend build steps. The registry lists all the pictures and their credits.

```sh
npm run registry
npm run serve
```

Open `http://localhost:8080/`. In the player, select **Fill**, **Cross out**, or **Erase** and tap a square. From the keyboard, Tab to the board, move with the arrow keys, and press Enter or Space to apply the selected mark. **F** fills, **X** crosses out, and **Backspace** erases. Empty marks are optional. A correct set of filled squares reveals the picture.

## Add a picture

**Your name beside a hidden picture puzzle**

Pick a starter, standard or showcase folio. The illustrated brief gives its grid, drawing requirements and estimated effort. [Quality guide and worked plates](docs/QUALITY.md)

1. Open the project on the Help Build desk and pick an open picture slot.
2. Read the slot's file under `desk/items/` and follow the format guide. Save the picture at its exact `slot_path`. [Picture format](docs/FORMAT.md)
3. Run `npm run check -- pictures/n004.json`, using your assigned file name. Look for `ACCEPTED:`.
4. Open a pull request titled with the item ID. Add only the assigned file. Use the public `lease_ref` in the Lease line. [Help Build desk](https://loopfunder.com/help-build/nonogram-almanac) · [Contribution rules](CONTRIBUTING.md)

## Project files

| Path | Purpose |
| --- | --- |
| `pictures/n001.json` to `pictures/n033.json` | One picture per filled slot |
| `pictures/index.json` | Generated catalog, including authors and stats |
| `desk/project.json`, `desk/items/`, `desk/words.json` | Desk contract, slot specs, and display text |
| `docs/FORMAT.md` | Format, solver rules, and drawing advice |
| `tools/desk-check/` | Pull request gate, picture checker, and item generator |
| `tools/registry/` | Catalog generation and attribution |
| `index.html`, `src/` | Static picture book and player |

Run `npm test` for the checker, player, registry, gate, and workflow tests. The real-history tests require a Git checkout. Run `node tools/desk-check/make-items.mjs` to regenerate the item files.

## Hosting

The Pages workflow builds the catalog from the default branch and its history. Set GitHub Pages to use GitHub Actions. Require the `desk-check` status on the default branch, block force pushes and deletion, and configure the trusted desk App for its branch and merge operations. Asset paths are relative so the same site works at the repository path or on its own domain.

Code is Apache 2.0 and pictures are CC BY 4.0. [Code license](LICENSE) · [Picture license](LICENSE-PICTURES) · [Attribution notice](NOTICE) · [Security reports](SECURITY.md)
