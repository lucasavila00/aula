# ADR 05: The test pyramid

## Decision

Each check runs at the lowest level that can see what it checks. A check that does not need a real browser does not run in one.

| Level | What it checks | How |
|---|---|---|
| State | The rules of the UI and of the workspace: what an event changes, and which effects it asks for | `reduce(state, event)` gives `{ state, effects }`, a pure function. Vitest in Node (`state.test.ts`, `workspace.test.ts`, `player.test.ts`). |
| Render | That a state writes the right DOM: text, ARIA attributes, the elements that show | `render` and `Page.render(moment)` on `MARKUP`, in happy-dom. Files `*.dom.test.ts`, in the Vitest project `dom`. |
| Edge | That an effect calls the right browser API, and a DOM event gives the right UI event | `UiEdge` with plain fakes, in happy-dom. |
| HTTP | Routes, headers, the files of a site, 404s | `aula web` in the test process on port 0, and `aula site` to a temporary folder, read with `fetch` (`web/web.test.ts`, `site.test.ts` in `packages/aula-cli-src/src`). |
| End to end | Only what needs a real browser | Playwright, Chromium, Firefox and WebKit. |

**What stays end to end:**

- layout and look (`player-look.spec.ts`, `render-budget.spec.ts`);
- real sound and the player's clock: the sound is the clock, so there is no fake clock;
- real Web Workers, cross-origin isolation, the service worker and Cache Storage;
- one real download of a voice (`voices.spec.ts`);
- the speed limits. Each limit is a promise to the viewer, so it stays an assertion in an end-to-end test: a seek to sound in less than 3 s, a click to "playing" in less than 2 s, and the pick of a second voice in less than 2 minutes. The code is made fast; the limit does not move.

**The UI code has one shape** (`packages/aula-app/src/ui/`): `state.ts` (the state, the events, the effects and `reduce`), `render.ts` (a plain, impure render), `edge.ts` (the side effects behind one interface) and `ui.ts` (the loop). It is plain TypeScript: no state library and no view library. happy-dom is the only test library, and only for the render and edge tests.

**Rules of every test:**

- It checks behaviour, never the text of the source.
- No mocks. A fake is a plain object that implements the interface.
- No retries, no skips, and no higher time limits to make a test pass. A flaky test is a bug: fix the cause.
- A check leaves the end-to-end suite only in the PR that adds its lower test.
- CI is the test. A web job has a suite limit of 510 s and a job limit of 10 minutes. When a job is near its limit, make the code or the setup faster. Do not add shards.
- Local browser runs make no sound on the developer's speakers.

## Why

End-to-end tests were most of the CI time, and the slowest job went over its limit. Most of them checked rules that do not need a browser, such as a caption toggle, the title of a URL or the headers of a route. In a browser, each such check pays for a page load, a build and the real clock of the sound, and each flaky step of the browser can fail it.

A pure `reduce` checks a rule in a few milliseconds, with no flake. A render test checks the DOM of a state with no layout and no sound. The end-to-end suite then holds only what needs a browser, and it stays small enough to run in all three browsers.

Issues: #1049 (the pyramid), #1048 (faster servers and clients), #1063 (a faster Vitest job).
