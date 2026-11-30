# Repository instructions

[README.md](README.md) has what lonim is, the scene format, the commands and the layout. [GUIDE.md](packages/lonim/GUIDE.md) has the rules for scripts, scenes, kits and reviews.

## Code

- Keep the engine domain-agnostic. Domain components, palettes and checks belong in userspace kits. `packages/example-kit` is only an example of one: add to it only what the examples need.
- Fix defects in the engine first. When a review finds a defect, ask if the engine could prevent it with a better API, a safer default or an automatic check.
- Every effect (files, time, child processes, the environment) is a DIY capability that the entry point passes in. Only entry files touch `process`, `Date`, `performance` or `globalThis` (`.oxlintrc.json`).
- Tests use plain fake capabilities. Mocks are forbidden in TypeScript (`.oxlintrc.json`).
- Beff validates the data that crosses a boundary (JSON files, child process output, HTTP).
- Keep inference imports lazy in `narrate.py`.
- Get process locks only through `lonim-lock` (the native tool) and `narration/heavy.py`.
- Hard-wire good defaults. Do not add settings, flags or version fields unless something must vary.

## Work

- Check a change to one section with `lonim section` stills and `lonim lint`. Build a whole video only when someone will watch it, or when an engine change affects every section.
- Do not write wait or poll loops. Run a command in the foreground, or in the background and wait for its completion notice. The heavy lock makes heavy jobs wait.
- Push and let CI run the test suites. Run tests locally to debug a failure.
- Add a changeset (`pnpm changeset`) to each PR that changes a published package.
- Write issues and PR descriptions for a reader who does not know the conversation.
- Do not force push to `main` or rewrite its history.
