# Repository instructions

This file is for the contributor to aula. [README.md](README.md) has what aula is. The docs for the person who asks for a video are [the website](packages/aula-homepage/docs/). The docs for the agent that makes a video are [`@beff/aula-method`](packages/aula-method): the skills, `METHOD.md`, `RULES.md`, `REVIEW.md` and `reference/`. The core packages never import it. A package or crate README says why it exists and how to work on it. A decision is in an ADR (`docs/adr/`).

## Wall of shame

Ideas that agents proposed again after the owner rejected them. Do not design, build or propose them.

| The bad idea | What we do |
| --- | --- |
| A paid voice waits until `aula check` has no errors, so that no speech is wasted. | Speech never waits for the checks, with any voice. Each sentence is stored, and the next build uses it ([ADR 79](docs/adr/79-speech-never-waits-for-the-checks.md)). |
| A lint rule or a structure test gets a list of exceptions ("undecided", known violations), so that it passes on wrong code. | A rule has no exceptions. It covers only the code that is right today. Correct the other code first, then add it. If we cannot keep a rule, delete it ([ADR 84](docs/adr/84-a-rule-has-no-exceptions.md)). |

## Setup

Install these tools. CI has the versions that it uses in [`ci.yml`](.github/workflows/ci.yml) and its [actions](.github/actions).

| Tool | What needs it |
| --- | --- |
| [Node](https://nodejs.org), of a version that `engines` of [`package.json`](package.json) permits | All. `pnpm install` stops on another version (`pnpm:devPreinstall`). |
| [Rust](https://rustup.rs), with rustup | The engine and the `aula` program |
| On Linux, the C compiler of musl (`musl-tools` on Debian and Ubuntu) | The `aula` program is static |
| [sccache](https://github.com/mozilla/sccache) 0.20 or later | The compile cache of all worktrees |
| ffmpeg and ffprobe on the PATH | The tests of `aula export` |
| [cargo-shear](https://github.com/Boshen/cargo-shear) and [cargo-rdme](https://github.com/orium/cargo-rdme) | `pnpm check:static` |

Then:

```bash
npm install --global pnpm
pnpm install
```

- pnpm runs as the version that `packageManager` of `package.json` names.
- `pnpm install` builds the WebAssembly component of the engine, the TypeScript of the Rust types, the Beff validators and the colour palette (`generated/`). TypeScript imports the component through bindings generated from its WIT file: the WIT file is the whole interface.
- When sccache is installed, `pnpm install` writes `.cargo/sccache.toml`, which Git ignores. Each `cargo` command then uses the compile cache that all worktrees share (`~/.cache/aula/sccache`). After you install or remove sccache, run `pnpm install` again.
- After a change to a crate or a WIT file, run `pnpm build:engine`. Chapter and kit edits need no build.

## Code

- Each thing has one place: a setting, a list, a decision, a component. The owner asks for a change one time, and it is correct in the whole product, with no test of each screen. Before you write a thing, search for it in the full repository. Do not add a second one that is a little different: change the one that exists. repolice checks this ([the rule](repolice/rules/one-place-for-each-thing.md)).
- A rule of aula is one sentence with no special case: a row of a table, a check, a lint, a limit. It has no list of names, no limit that nobody asked for, no look at a neighbour and no branch for one input. When it cannot know, it asks, or it is deleted. repolice checks this ([the rule](repolice/rules/a-rule-has-no-special-case.md)).
- A repolice report has no correction, and the first idea for one is usually wrong. Before any code, the agent that corrects it writes in the issue the one sentence of the rule after the correction, and the lines that go away. A correction that adds a list, a limit, a branch or an exception is wrong: delete more.
- Before a PR that changes a rule of aula is ready, an agent that wrote no part of it and has no brief reads only the diff and `repolice/rules/a-rule-has-no-special-case.md`, and puts its places in the PR. With one place, the PR stays a draft.
- A PR that changes code does not change a file of `repolice/rules/`.
- A project is a folder with an `aula.json`. `aula.json` lists the videos, each with its title, its music and the paths of its chapters, its thumbnail and its theme: only these are code. `package.json` has no aula configuration. A video imports only its own files and packages. Do not add a second shape.
- `IMPORTS` (`packages/dev-scripts/imports.ts`) says what a crate of `crates/` or a package can use. CI fails on all other uses. Each line says in `why` for what reason its imports are correct. A crate or a package with no line there or in `SEPARATE` (`packages/dev-scripts/separate.ts`, which says its kind (library, logic or app) and why it is separate) fails CI: correct its imports first, then add its two lines. Add a name to a line only when the use belongs to the job of that crate or package. Put new logic in the engine (Rust).
- Write a type or a constant that Rust and TypeScript both use one time, in Rust. `pnpm install` writes the TypeScript ([`typescript` of `crates/aula-contract`](crates/aula-contract/src/typescript.rs) has the list of the files).
- Import a package only by an entry of its `exports`. No path goes from one package into the folder of another one: `aula/stay-in-package` checks it. A crate has no path into another crate or package either: it gets the file from that crate, and the boundary test checks it. Its tests find the fixture videos with `env!("AULA_FIXTURES")`. Only `@beff/aula`, `@beff/aula-method`, `@beff/aula-cli` and `@beff/aula-voice` are public; split code by role, not by what npm publishes.
- Keep the engine domain-agnostic. Domain components, palettes and checks belong in userspace kits. The generic presentation of every video (the chapter card, the theme) belongs in `m`, the TypeScript standard library of `@beff/aula` (`m.card`, `m.theme`). The engine gives it only small hooks. `kit` is only an example of one: add to it only what the videos and fixtures need.
- A new part of the authoring API has the form of Manim ([ADR 69](docs/adr/69-the-authoring-api-has-the-form-of-manim.md)). What is not an object in the picture is only set, never read ([ADR 69](docs/adr/69-the-authoring-api-has-the-form-of-manim.md#the-camera-is-only-set)).
- An object is in world space or in screen space ([ADR 71](docs/adr/71-the-camera-changes-the-world.md)). An effect is a part of the engine, and a video gives no shader ([ADR 72](docs/adr/72-canvas-2d-and-a-fixed-set-of-effects.md)).
- Fix defects in the engine first. When a review finds a defect, ask if the engine could prevent it with a better API, a safer default or an automatic check.
- All React code of aula has one rule set and one build with the React Compiler ([ADR 35](docs/adr/35-one-react-approach.md)).
- In aula-cloud, the player only plays the video. A feature of aula-cloud is in the web app: the player sends it an event ([ADR 53](docs/adr/53-the-player-plays-the-web-app-does-the-rest.md)).
- aula-cloud never closes a comment by itself: a person or an agent names the comment that is done ([ADR 54](docs/adr/54-a-comment-closes-only-when-someone-says-so.md)).
- An agent can undo only what it did itself, and never what a person did ([ADR 55](docs/adr/55-an-agent-can-undo-only-its-own-action.md)).
- In aula-cloud, a commit belongs to one draft or to one version. The push checks it, and all other code assumes it ([ADR 56](docs/adr/56-a-commit-has-one-draft-or-one-version.md)).
- A list with no items shows its placeholder: `items.length === 0` of that list decides, and nothing else ([ADR 50](docs/adr/50-an-empty-list-shows-its-placeholder.md)).
- aula has one component library (`aula-ui`), one stylesheet and one palette. The aula-cloud web app and the pages of the player around the video use Kumo; the box of the video and the MCP card do not ([ADR 37](docs/adr/37-one-design-system.md)).
- The lint and type rules of this section are for aula's implementation. Video code (the top-level folders `examples/`, `fixtures/` and `projects/`) has a lighter profile: `tsconfig.video.json`, the `VIDEO_CODE` override of `oxlint.config.ts`, and no unused-export check in `knip.jsonc`. Write it as plain code; do not change a video or a kit only to please an implementation rule.
- Every effect (files, time, child processes, the environment) is a DIY capability that the entry point passes in. Only entry files touch `process`, `Date`, `performance` or `globalThis` (`oxlint.config.ts`).
- A value that must be closed (a folder, a mixer) has `[Symbol.dispose]` or `[Symbol.asyncDispose]`. Close it with `using` or `await using`, not with `try` / `finally`: an error then also closes it. In a test, make a temporary folder with `fs.mkdtempDisposable`.
- Beff validates data that aula did not write (JSON files, OPFS, HTTP from other servers). Data that aula writes in the same run is read as its type.
- Hard-wire good defaults. Do not add settings, flags or version fields unless something must vary.
- Dead code fails CI (knip, `cargo shear`, rustc's `dead_code`): delete it. Make a Rust item `pub` only when another crate uses it: the job `hawk` of CI checks it ([`hawk.toml`](hawk.toml)).
- Until aula v1, we can reset an aula-cloud install ([ADR 27](docs/adr/27-cloud-reset-before-v1.md)): write no code that supports the stored files or the links of an older release. Change the layout of the files or a link format in place.
- A change of the tables of aula-cloud is a new numbered file that keeps the data ([ADR 46](docs/adr/46-cloud-server.md#the-migrations)). A released file never changes.

## Errors

An error is one of two kinds:

| Kind | What to do |
| --- | --- |
| A failure that goes up to the top | Throw it where it happens, with its fix (`fault(message, fix)` of `aula-engine`), or let the library error go. Nothing catches or wraps it on the way. |
| A failure that a caller handles | Return an `Either` (of `aula-contract/either`), or `null` when it needs no message. The caller branches. |

- Each process has one top-level handler: the CLI entry, the player (`packages/aula-player/src/services.ts`) and the aula-cloud web app (`packages/aula-cloud-client/src/main.tsx`). The player and the web app show the same error screen and bug report (`packages/aula-ui/src/crash-screen.tsx`).
- `parseJson(text)` (`packages/aula-contract/src/either.ts`) is the one adapter of `JSON.parse` in `packages/*/src`.
- `aula/no-catch` rejects `catch`, `.catch(`, `.then(ok, fail)` and `Promise.allSettled`. Its `files` option in `oxlint.config.ts` lists the files (or `<file>#<function>`) that may catch. Do not disable it with a comment.
- `aula/no-own-error-check` keeps `instanceof` checks of aula's own errors in the top-level handler files. `aula/keep-cause` wants `{ cause }` on a `new Error(…)` in a catch.
- `aula/no-swallow` and the floating-promise rules fail on a swallowed error.

## Tests and checks

```bash
pnpm check:static     # CI's lint and rust-lint jobs, and the pre-push hook
pnpm test             # cargo test, Vitest, narration tests
pnpm test:web         # Playwright
```

- Write an e2e or integration test (fixtures, stills, Playwright). Do not keep a unit test when a test of an upper layer checks the same behaviour.
- Tests live in the package's `test/` folder, mirroring `src/` (`src/render/x.ts` is tested by `test/render/x.test.ts`), never in `src/`. Fixtures and fakes that only tests use live in `test/` too.
- Tests use plain fake capabilities. Mocks are forbidden in TypeScript (`oxlint.config.ts`).
- A wait in a test without a browser gives up after 5 seconds, at most 10.
- A `ci.yml` job takes 10 minutes or less, setup included. Make a slow test faster; do not raise the limit.
- A failed CI job: retry it once, assuming it is a flake, and watch the new run. If the same job fails twice, it is not a flake: find and fix the root cause, and do not retry it again as a workaround.
- Tests download pinned files into `~/.cache/aula/assets/` (or `AULA_CACHE`). Playwright never downloads from the internet.
- The golden frames: [packages/web-tests](packages/web-tests/README.md). Benchmarks, the stress bench and Manim parity: [packages/dev-scripts](packages/dev-scripts/README.md).

## Lock files

- Git keeps `Cargo.lock`, `pnpm-lock.yaml` and each `uv.lock`. CI and the scripts use them frozen. To change a dependency, change the manifest, update the lock file and commit it.
- GitHub Actions are pinned to a commit SHA.

## Videos and fixtures

- `projects/` has only the real videos: full videos made with the skill, that a person watches. It has one project per language, each its own workspace package: `projects/en/`, `projects/pt-br/` and `projects/es/`. The public website is a homepage and five docs pages (`packages/aula-homepage`) at the site root and the site that `aula build` writes for each project under `/<lang>/`.
- `fixtures/` has the small fixture videos that the tests, the docs and the bench use, in `fixtures/<name>/`. The public website does not show them.
- Tests never read `projects/`: no test, bench or script reads a real video's folder, text, audio or scene. What `projects/` still needs checked stays the `aula check` step of CI.
- A new real video is a new folder in `projects/<lang>/` and a new entry in the `videos` of `projects/<lang>/aula.json`, at its place in the list of the site. A new fixture is a new folder in `fixtures/` and a new entry in the `videos` of `fixtures/aula.json`. `fixtures/pages/`, `language-pt-br/` and `language-es/` are their own projects.
- Do not add a fixture to `projects/`. Work that is not complete stays on a branch.
- `first-video` uses only `m`; the other fixtures use the kit (`examples/example-kit`). `two-columns` is the fixture of the CLI, renderer and player tests. `bank-funding-and-solvency` is the full model video.
- Run `pnpm aula check` in the project (`projects/<lang>` or `fixtures`; one video with `--video <id>`).
- The first-level folder says what its code is for. JS and TS live only in `packages/` (aula's code, tooling included), `examples/`, `fixtures/` and `projects/`. The boundary test fails on code anywhere else. Rust lives in `crates/`.

## The documentation

- Write in [Simplified Technical English](https://www.asd-ste100.org), for a human reader: headings, short paragraphs, tables and small code examples.
- A doc keeps only what holds today: no history. Each fact is in one place; other texts link to it.
- The website docs (`packages/aula-homepage/docs/`) are one screen each, with no code.
- `reference/` of `@beff/aula-method` gives what a video calls, its arguments, its errors and the commands. It names no file of this repository: it ships on npm.
- A crate's README comes from its crate doc: edit the `//!` doc, then run `cargo rdme`.

## Work

- Check a change to one chapter with `aula check <chapter>` and `aula preview` stills. Build a whole video only when someone will watch it, or when an engine change affects every chapter.
- Do not write wait or poll loops. Run a command in the foreground, or in the background and wait for its completion notice.
- Push and let CI run the test suites. Run tests locally to debug a failure.
- The pre-push hook (`.githooks/pre-push`, installed by `pnpm install`) runs `pnpm check:static` before each push. Never push with `--no-verify`: fix the error.
- Use few GitHub API calls. The account has 5,000 REST calls an hour, and every agent shares them. `gh run watch` and `gh pr checks --watch` poll every 3 seconds by default: always pass `--interval 60`, run one watch for each CI run, in the background, and wait for its completion notice. Do not run `gh pr checks`, `gh pr view` or `gh run list` again and again to see if something changed.
- Push over SSH, with git: `git push git@github.com:lucasavila00/aula.git HEAD:<branch>`. SSH can push every file, `.github/workflows/` too, and it uses no API call.
- If a `gh` call fails with "API rate limit exceeded", stop the `gh` calls until the reset time (`gh api rate_limit`) and do local work.
- Add a changeset (`pnpm changeset`) to each PR that changes a published package. A change to a private package that the CLI bundles is a change to `@beff/aula-cli`.
- Write issues and PR descriptions for a reader who does not know the conversation.
- Do not force push to `main` or rewrite its history.

### Releases

A pushed tag makes the whole release ([ADR 49](docs/adr/49-a-tag-makes-a-release.md)). Make a release only when the owner asks for it.

1. Make a branch from `main`, run `pnpm version-packages`, and open the PR "Version packages". The owner merges it.
2. Wait until CI of that commit of `main` is green.
3. Push the tag of the version on that commit:

   ```sh
   git fetch origin main
   git tag v<version> <commit of main>
   git push git@github.com:lucasavila00/aula.git v<version>
   ```

4. Watch the run of `publish.yml`. The release is done when its last job, `released`, is green.

- Do not run `npm publish`, and do not make a release on the GitHub website or with `gh release create`.
- Do not move a tag, and do not use one again. When a release fails, read [the release steps](.changeset/README.md#release), then fix it with a new version.

### Worktrees

A new worktree needs a long `pnpm install` and a cold Rust build. Reuse one instead.

1. The coordinator gives each agent a worktree in its brief. A worktree is free when its agent is done.
2. The agent starts its branch in that worktree, then installs:

   ```sh
   git fetch origin main && git switch -c <branch> origin/main
   pnpm install
   ```

   `pnpm install` is fast in a used worktree, and it makes the generated files again. Cargo reuses `target/`.
3. The agent works only in its worktree, and pushes all of its work.
4. Make a new worktree only when every worktree has an agent. Name it by a slot number, not by its task: `../aula-pool/1`, `../aula-pool/2`. The branch changes; the slot stays.

At most 3 agents compile Rust at the same time on a computer with 64 GB of memory. One `pnpm check:static` uses up to 5.2 GB, and one `pnpm test rust` up to 3 GB.

Cargo keeps the files of old builds in `target/`. To get the disk space back, delete `target/debug` and `target/<target of the program>/debug` (for example `target/x86_64-unknown-linux-musl/debug`) when no agent uses the worktree. The next build takes the dependencies from the cache.

## Wall of shame

Bugs that we made again and again. Check your change for them.

| Mistake | Bugs | Do this |
| --- | --- | --- |
| The title card (chapter 0) is forgotten, for example in a sum | 5: #193, #664, #922, #2650, #2741 | Test with the title card and a chapter after it. |
| A saved time is used after the timeline changed, for example with another voice | 4: #522, #2515, #2845, #2861 | Keep the place (chapter, paragraph), not the second ([ADR 57](docs/adr/57-a-link-has-a-paragraph-not-a-time.md)). |
| A time of the chapter is read as a time of the video, or the reverse | 2: #2798, and the clips of #3196 | Say in the type or its comment what the time counts from. Test with a chapter after the first. |

## Known issues

Open limits that we keep. Do not report them again. If one causes a real problem, open a new issue that links to the old one.

| Limit | Issue |
| --- | --- |
| In the player, aula-voice-tts runs on one thread (30× real time is enough). | #366 |
| aula does not stop chapter code that changes a global or reads state that another chapter changes. | #414 |
| Playwright's WebKit on Linux sometimes freezes during playback. Re-run the job. Remove this row when Playwright ships WebKit r2411. | #1565 |
