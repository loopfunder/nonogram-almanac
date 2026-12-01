# Security

The pull request author controls the added file's path, mode, contents, and title. The `pull_request` workflow checks out the trusted base commit and fetches the merge commit into a bare repository as data. It runs the base branch's code, checks the file against base item specs and pictures, and requires a matching accepted verdict. Its token is read-only. The workflow uses it for the fetch and persists no credentials.

A contributor can add only one new regular slot file. The gate screens its path, size, mode, UTF-8 encoding, and title. The checker rejects malformed data and caps the uniqueness proof. The browser renders contributed title and note as text. Picture files provide no executable code, asset paths, or attribution fields.

Only the desk App can remove an existing picture. The gate checks the App's user ID from base configuration, the originating repository, the desk removal branch, and the one-file deletion. Removals skip the picture solver.

Report possible bypasses privately via GitHub's private vulnerability reporting or directly to the project maintainer, `@msanchezgrice`. Include the affected file or workflow, the expected behavior, and the observed result. Use a private channel for reproducible inputs. Report issues with the published artwork separately.
