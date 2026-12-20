# aula-storybook

The Storybook of aula's web UI: the player (`aula-player`) and the aula-cloud web app and MCP card (`aula-cloud-client`). It shows frozen states of their parts, such as the loading splash and each page of aula-cloud, to look at and debug without the timing of a real load or a server.

## Work on it

```bash
pnpm storybook         # serves it at http://localhost:6006
pnpm build-storybook   # CI runs this
```

- To add a story, add `src/<part>/<name>.stories.tsx`. The cloud pages and their fixture props are in `src/cloud/`.
- Render the part with the app's own code, imported by relative path. Never copy app code into a story.
- If the app paints a state with its timing, split the painting into a function, and call it from the app and from the story.
- The cloud page stories render the Inertia pages with fixture props from `src/cloud/fixtures.ts`, and the Artifacts blocks read the fake `fetch` that answers from the fixture repository in that file.
- The draft and version stories read the props of pages of a live install from `src/cloud/real/` (`src/cloud/real.ts`). Keep a fixture of `fixtures.ts` only for a state that the live install does not have. To save the pages again, a signed-in person runs `packages/dev-scripts/cloud-fixtures.ts` (its header has the command), then looks at each file before the commit.
- The Storybook build uses the shared React Compiler plugin (`aula-engine/web`) which compiles the React code of every package (ADR 35). Kumo stays as vendored.
- It ships the one Tailwind stylesheet of the repository (`generated/app.css` of `aula-ui`, #2156) as `aula-app.css`, linked by `.storybook/preview-head.html`. It runs no Tailwind itself.
