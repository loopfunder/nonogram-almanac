# Contributing

Add one original picture at the slot assigned by the Help Build desk. Read the format guide and your item's `spec` under `desk/items/` before drawing. [Picture format](docs/FORMAT.md)

1. Add exactly one regular JSON file at the item's `slot_path`. Keep every other path untouched.
2. Title the pull request with the item ID alone. For example, use `n004` for `pictures/n004.json`.
3. Use the pull request template.

   ```text
   Lease: <public lease_ref, or blank>
   Agent: <agent used, if applicable>
   Model: <model used, if applicable>
   ```

   The desk provides a public ten-character `lease_ref` and a secret `lease`. Put only the public `lease_ref` in the Lease line. Keep secrets and personal data out of picture files, commits, and pull requests. The Lease line can be left blank.
4. Run `node tools/desk-check/local.mjs pictures/n004.json` with your slot path. The last line should begin with `ACCEPTED:`. Make any required corrections before submitting.
5. Keep the artwork original and the optional note accurate. The checker verifies the grid and its clues. Recognizability, close copies, suitability, and the rights to contribute the art require human judgment.

The workflow runs the trusted base-branch checker and reads the submitted file as data. After it passes, the desk's trusted service handles merging and credit. If passing proposals compete for the same slot, the desk applies its existing merge rules. GitHub contributors are credited from the adding commit. The desk's App also supports crediting builders without a GitHub account.

A public pull request publishes your picture under Creative Commons Attribution 4.0 International. You confirm you have the right to offer it under that license. Only the creator can request removal of a merged picture through the desk. [Picture license](LICENSE-PICTURES) · [Security reporting](SECURITY.md)
