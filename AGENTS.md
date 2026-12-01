# Repository instructions

[README.md](README.md) has what aula is and links to the docs. [docs/humans/](docs/humans/) is for the person who asks for a video. [docs/agents/](docs/agents/) is for the agent: the setup, the chapter format, the API, kits, the commands and the layout ([Development](docs/agents/development.md)). The framework [`packages/aula-method`](packages/aula-method) has the production skill and the rules for scripts, pictures and reviews. The core packages never import it.

## Code

- A project is a folder `projects/<name>/` with `index.ts` (`defineProject`), its chapter modules and its other files. The folder that has `projects/` is the workspace. No file lists the projects, and `package.json` has no aula configuration. A project imports only its own files and packages, so `aula bundle` zips the folder with its packages. Do not add a second shape.
- Keep the engine domain-agnostic. Domain components, palettes and checks belong in userspace kits. `kit` is only an example of one: add to it only what the videos and examples need.
- Fix defects in the engine first. When a review finds a defect, ask if the engine could prevent it with a better API, a safer default or an automatic check.
- Every effect (files, time, child processes, the environment) is a DIY capability that the entry point passes in. Only entry files touch `process`, `Date`, `performance` or `globalThis` (`.oxlintrc.json`).
- Tests use plain fake capabilities. Mocks are forbidden in TypeScript (`.oxlintrc.json`).
- Beff validates data that aula did not write (JSON files, OPFS, HTTP from other servers). Data that aula writes in the same run is read as its type.
- Keep inference imports lazy (`packages/aula-cli/src/kokoro.ts`, `narration/kokoro_mlx.py`).
- Get process locks only through `packages/aula-cli/src/locks.ts`.
- Hard-wire good defaults. Do not add settings, flags or version fields unless something must vary.

## Videos and examples

- `projects/` has only the real videos: full videos made with the skill, that a person watches. The Pages site ships every project of `projects/` (`aula bundle`), with no list to edit.
- `examples/` has the small examples and the test fixtures that the tests, the docs and the bench use, in `examples/projects/`. The Pages site does not ship them.
- A new real video is a new folder in `projects/`. A new test case or docs example is a new folder in `examples/projects/`. No file lists them.
- Do not add a draft or a fixture to `projects/`.
- They are two workspaces that share the kit (`kit/`, `example-kit`). Run a command for a real video from the repository root, and for an example from `examples/`: `pnpm aula check <slug>`, `pnpm aula web`.

## Work

- Check a change to one chapter with `aula check <project> <chapter>` and `aula preview` stills. Build a whole video only when someone will watch it, or when an engine change affects every chapter.
- Do not write wait or poll loops. Run a command in the foreground, or in the background and wait for its completion notice. The heavy lock makes heavy jobs wait.
- Push and let CI run the test suites. Run tests locally to debug a failure.
- Add a changeset (`pnpm changeset`) to each PR that changes a published package.
- Write issues and PR descriptions for a reader who does not know the conversation.
- Do not force push to `main` or rewrite its history.
