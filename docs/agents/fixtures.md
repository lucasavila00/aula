# Fixtures

[`fixtures/`](../../fixtures) has the small videos that the tests, the docs and the bench use.

- A new fixture is a new folder and a new line in the `videos` of `fixtures/index.ts`.
- `pages/`, `language-pt-br/` and `language-es/` are their own roots, not in `index.ts`.
- Run `pnpm aula check` and `pnpm aula web` in `fixtures/`. Run `pnpm format` before you push.
- `first-video` and `first-video-draft` use only `m`. The others use [`example-kit`](../../examples/example-kit).
- A folder name with "draft" is a script with open moves, not `AulaVideo({ draft: true })`.
- `two-columns` is the fixture of the CLI, renderer and player tests.
- `bank-funding-and-solvency` is the full model video: read each chapter with its storyboard notes. Its theme adds a domain rule ([accounting.ts](../../fixtures/bank-funding-and-solvency/accounting.ts)).
