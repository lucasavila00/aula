# Repository instructions

For the contributor to aula. [README.md](README.md) has what aula is. [`@beff/aula-method`](packages/aula-method) is for the agent that makes a video. A package or crate README says why it exists. A decision is in an ADR (`docs/adr/`): read those of the part that you change.

CI checks many more rules than this file has. Its errors say what to do.

## Wall of shame

Do not propose these again. The owner rejected them.

| The bad idea | What we do |
| --- | --- |
| A paid voice waits until `aula check` has no errors | Speech never waits for the checks ([ADR 79](docs/adr/79-speech-never-waits-for-the-checks.md)) |
| A lint or a structure test gets a list of exceptions | Correct the code first, then add the rule, or delete the rule ([ADR 84](docs/adr/84-a-rule-has-no-exceptions.md)) |

We made these bugs again and again. Check your change for them.

| Mistake | Do this |
| --- | --- |
| The title card (chapter 0) is forgotten, for example in a sum | Test with the title card and a chapter after it |
| A saved time is used after the timeline changed | Keep the place (chapter, paragraph), not the second ([ADR 57](docs/adr/57-a-link-has-a-paragraph-not-a-time.md)) |
| A time of the chapter is read as a time of the video | Say in the type what the time counts from. Test with a chapter after the first |

## Setup

Install [Node](https://nodejs.org) (`engines` of [`package.json`](package.json)), [Rust](https://rustup.rs) with rustup, [sccache](https://github.com/mozilla/sccache) 0.20 or later, ffmpeg, [cargo-shear](https://github.com/Boshen/cargo-shear), [cargo-rdme](https://github.com/orium/cargo-rdme), and on Linux `musl-tools`. Then:

```bash
npm install --global pnpm
pnpm install          # also makes the generated files
pnpm build:engine     # after a change to a crate or a WIT file
```

## Code

- **Each thing has one place.** Search the full repository before you write a thing. Change the one that exists; do not add a second one ([the rule](repolice/rules/one-place-for-each-thing.md)).
- **A rule is one sentence with no special case**: no list of names, no limit that nobody asked for, no branch for one input. When it cannot know, it asks, or it is deleted ([the rule](repolice/rules/a-rule-has-no-special-case.md)).
- For the reports of repolice, or to change a rule of aula, follow the skill [repolice-fix](.claude/skills/repolice-fix/SKILL.md). A PR that changes code changes no file of `repolice/rules/`.
- Put new logic in Rust. Write a type that Rust and TypeScript both use one time, in Rust.
- A new crate or package needs its line in `packages/dev-scripts/imports.ts` and `separate.ts`. Correct the imports, not the list.
- Keep the engine domain-agnostic. Domain components belong in kits. The presentation of every video belongs in `m` (`m.card`, `m.theme`).
- The authoring API has the form of Manim ([ADR 69](docs/adr/69-the-authoring-api-has-the-form-of-manim.md)).
- Correct a defect in the engine first: a better API, a safer default or a check.
- React: [ADR 35](docs/adr/35-one-react-approach.md). Design and components: [ADR 37](docs/adr/37-one-design-system.md). The player only plays; the web app does the rest: [ADR 53](docs/adr/53-the-player-plays-the-web-app-does-the-rest.md).
- Every effect (files, time, processes, the environment) is a DIY capability that the entry point passes in.
- Close a value with `using` or `await using`, not with `try` / `finally`.
- Beff validates only data that aula did not write.
- Hard-wire good defaults. Add no setting, flag or version field unless something must vary.
- Until aula v1, write no code for the files or links of an older release ([ADR 27](docs/adr/27-cloud-reset-before-v1.md)). A change of the tables of aula-cloud is a new numbered migration that keeps the data. A released migration never changes.
- Code in `examples/`, `fixtures/` and `projects/` is plain video code. Do not change it only to please a rule of the implementation.

## Errors

| Kind | What to do |
| --- | --- |
| A failure that goes up to the top | Throw it where it happens, with its fix (`fault(message, fix)` of `aula-engine`), or let the library error go. Nothing catches or wraps it. |
| A failure that a caller handles | Return an `Either` (of `aula-contract/either`), or `null` when it needs no message. |

Each process has one top-level handler. Only the files in the options of `aula/no-catch` (`oxlint.config.ts`) may catch.

## Tests

```bash
pnpm check:static     # the pre-push hook
pnpm test             # cargo test, Vitest, narration tests
pnpm test:web         # Playwright
```

- Push, and let CI run the tests. Run one here only to debug a failure.
- Write an e2e or integration test. Keep no unit test of what an upper layer checks.
- Tests live in `test/`, never in `src/`. Mocks are forbidden: pass plain fake capabilities.
- A wait without a browser gives up after 5 seconds, at most 10. A CI job takes at most 10 minutes: make a slow test faster.
- Retry a failed CI job one time. If it fails again, correct the cause.
- Golden frames: [packages/web-tests](packages/web-tests/README.md). Benchmarks and Manim parity: [packages/dev-scripts](packages/dev-scripts/README.md).

## Videos

- A project is a folder with an `aula.json`, which lists its videos. A video imports only its own files and packages.
- `projects/` has only real videos, one project for each language. Tests never read it. Work that is not complete stays on a branch.
- `fixtures/` has the small videos of the tests, the docs and the bench.
- Check one chapter with `aula check <chapter>` and `aula preview`. Build a whole video only when someone will watch it.

## Texts

- Write docs, issues and PRs in [Simplified Technical English](https://www.asd-ste100.org), for a reader who does not know the conversation.
- A doc has only what holds today, and each fact is in one place.
- `reference/` of `@beff/aula-method` ships on npm: it names no file of this repository. The website docs are one screen each, with no code.
- A crate's README comes from its `//!` doc: run `cargo rdme`.

## Work

- Never push with `--no-verify`, never force push, and never push to `main`.
- Push over SSH: `git push git@github.com:lucasavila00/aula.git HEAD:<branch>`.
- All agents share 5,000 GitHub API calls an hour. Watch a CI run one time, in the background, with `--interval 60`. Write no poll loops.
- Add a changeset (`pnpm changeset`) when a published package changes. A private package that the CLI bundles counts as `@beff/aula-cli`.
- Make a release only when the owner asks: [the steps](.changeset/README.md#release).
- Work only in the worktree of your brief (`../aula-pool/<number>`). Start with `git fetch origin main && git switch -c <branch> origin/main && pnpm install`. Make no new worktree while one is free.
- At most 3 agents compile Rust at the same time. To get disk space back, delete `target/debug` and `target/<target>/debug` of a worktree that no agent uses.

## Known issues

Do not report these again.

| Limit | Issue |
| --- | --- |
| In the player, aula-voice-tts runs on one thread | #366 |
| aula does not stop chapter code that changes a global or reads state of another chapter | #414 |
| Playwright's WebKit on Linux sometimes freezes during playback: re-run the job | #1565 |
