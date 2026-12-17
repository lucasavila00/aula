# Repository instructions

[README.md](README.md) has what aula is and links to the docs. [The docs on the website](packages/aula-homepage/docs/) are for the person who asks for a video. [docs/agents/](docs/agents/) is for the agent: the setup, the chapter format, the API, kits, the commands and the layout ([Development](docs/agents/development.md)). The framework [`packages/aula-method`](packages/aula-method) has the production skill and the rules for scripts, pictures and reviews. The core packages never import it.

## Code

- A root is a folder with an `aula.json` ([Arguments](docs/agents/cli.md#arguments)). No file lists the videos, and `package.json` has no aula configuration. A video imports only its own files and packages. Do not add a second shape.
- The JS packages have layers: shells (the CLI and the app) do only I/O, core packages have all the logic, and userspace builds on the core. Imports go down only. [Packages](docs/agents/development.md#packages) has the role, the layer and the allowed imports of each package, and `packages/dev-scripts/test/boundary.test.ts` checks them. Put new logic in a core package, not in a shell.
- Keep the engine domain-agnostic. Domain components, palettes and checks belong in userspace kits. The generic presentation of every video (the chapter card, the docked heading, the theme) belongs in `m`, the TypeScript standard library of `@beff/aula` (`m.card`, `m.theme`). The engine gives it only small hooks. Refer to [The layers](docs/agents/development.md#the-layers-engine-m-and-kits). `kit` is only an example of one: add to it only what the videos and fixtures need.
- Fix defects in the engine first. When a review finds a defect, ask if the engine could prevent it with a better API, a safer default or an automatic check.
- The lint and type rules of this section are for aula's implementation. Video code (the top-level folders `examples/`, `fixtures/` and `projects/`) has a lighter profile: `tsconfig.video.json`, the `VIDEO_CODE` override of `oxlint.config.ts`, and no unused-export check in `knip.jsonc`. Write it as plain code; do not change a video or a kit only to please an implementation rule.
- A capability is I/O that the entry chooses: files, the network, time, the log, the environment, processes and threads, the DOM, the narrator that speaks a cue, and `runStorage` (the values of one run). The entry makes the bag one time with `Capabilities.create`. No other code makes, extends or overrides a bag. A function that does an effect takes `capabilities: Capabilities<…>` as its first parameter. Its other parameters are data, never a built value. A value that is built from the bag (the engine, a tagger, the pool) is not a capability: a plain function `x(capabilities)` makes it and keeps it with `once(capabilities, key, make)` ([ADR 19](docs/adr/19-capabilities-are-io.md)). Only entry files touch `process`, `Date`, `performance` or `globalThis` (`oxlint.config.ts`).
- Export plain functions that take the bag as the first parameter. Write a factory or an interface only when the value holds state, must be closed, or is made once. An interface with one implementation and no fake is not a seam. A capability with one function is that function, not an object with one method.
- Tests use plain fake capabilities. Mocks are forbidden in TypeScript (`oxlint.config.ts`).
- Tests live in the package's `test/` folder, mirroring `src/` (`src/render/x.ts` is tested by `test/render/x.test.ts`), never in `src/`. Fixtures and fakes that only tests use live in `test/` too.
- A value that must be closed (a folder, a bundler, a mixer) has `[Symbol.dispose]` or `[Symbol.asyncDispose]`. Close it with `using` or `await using`, not with `try` / `finally`: an error then also closes it. In a test, make a temporary folder with `fs.mkdtempDisposable`.
- Beff validates data that aula did not write (JSON files, OPFS, HTTP from other servers). Data that aula writes in the same run is read as its type.
- Keep inference imports lazy (`packages/aula-voice/src/node.ts`).
- Hard-wire good defaults. Do not add settings, flags or version fields unless something must vary.

## Videos and fixtures

- `projects/` has only the real videos: full videos made with the skill, that a person watches. It has one root per language, each its own workspace package: `projects/en/`, `projects/pt-br/` and `projects/es/`. The public website is a homepage and four docs pages (`packages/aula-homepage`) at the site root and the `aula site` of each root under `/<lang>/`: each site shows the videos that `projects/<lang>/index.ts` lists.
- `fixtures/` has the small fixture videos that the tests, the docs and the bench use, in `fixtures/<name>/`. The public website does not show them.
- Tests never read `projects/`: no test, bench or script reads a real video's folder, text, audio or scene. They read `fixtures/` only (the boundary test may name `projects/` as a workspace folder). What `projects/` still needs checked stays the `aula check` step of CI.
- A new real video is a new folder in `projects/<lang>/` with its `id`, and a new line in the `videos` of `projects/<lang>/index.ts`: the place in `videos` is its place in the list of the site of that language ([The order of the videos](docs/agents/web.md#the-order-of-the-videos)). A new test fixture is a new folder in `fixtures/`, and a new line in the `videos` of `fixtures/index.ts`.
- Do not add a draft or a fixture to `projects/`. For work that is not complete in a series, use `AulaVideo({ draft: true })`. `aula check`, `aula web` and `aula site` skip it unless you pass `--include-drafts`. A draft is hidden, not removed: its code stays in the site ([Draft videos](docs/agents/web.md#draft-videos)).
- Both use the kit (`examples/example-kit/`, `example-kit`). Run `pnpm aula check` in the root (`projects/<lang>` or `fixtures`; one video with `--video <id>`).
- The first-level folder says what its code is for. JS and TS live only in four folders: `packages/` (aula's code, tooling included: every rule), `examples/` (example code for users, such as the kit), `fixtures/` (the test fixture videos) and `projects/` (the real videos). The boundary test fails on code anywhere else. A new package of aula goes in `packages/`; a new example goes in `examples/`.

## Work

- Check a change to one chapter with `aula check <chapter>` and `aula preview` stills. Build a whole video only when someone will watch it, or when an engine change affects every chapter.
- Do not write wait or poll loops. Run a command in the foreground, or in the background and wait for its completion notice.
- Push and let CI run the test suites. Run tests locally to debug a failure.
- The pre-push hook (`.githooks/pre-push`, installed by `pnpm install`) runs the static checks of CI's lint job (`pnpm check:static`) before each push. Never push with `--no-verify`: fix the error.
- Use few GitHub API calls. The account has 5,000 REST calls an hour, and every agent shares them. `gh run watch` and `gh pr checks --watch` poll every 3 seconds by default: always pass `--interval 60`, run one watch for each CI run, in the background, and wait for its completion notice. Do not run `gh pr checks`, `gh pr view` or `gh run list` again and again to see if something changed.
- Push over SSH, with git: `git push git@github.com:lucasavila00/aula.git HEAD:<branch>`. SSH can push every file, `.github/workflows/` too, and it uses no API call.
- If a `gh` call fails with "API rate limit exceeded", stop the `gh` calls until the reset time (`gh api rate_limit`) and do local work.
- Add a changeset (`pnpm changeset`) to each PR that changes a published package.
- Write issues and PR descriptions for a reader who does not know the conversation.
- Before you open an issue, read [Known issues](docs/agents/known-issues.md). Do not report a limit that it lists.
- Do not force push to `main` or rewrite its history.
