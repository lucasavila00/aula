# aula-cloud-client

The web app and the MCP card of aula-cloud. It is private: `aula-cloud-worker` embeds its build, and `@beff/aula-cloud` ships the Worker. What the app does is in the [AGENTS.md](../aula-cloud/AGENTS.md) of `@beff/aula-cloud`.

| File | Does |
| --- | --- |
| `src/main.tsx`, `src/pages.tsx` | The web app in the browser: Inertia renders the component of each page. The page props come from `aula-cloud-core`. |
| `src/app.css` | The one Tailwind stylesheet of the web app, with Kumo's components and the pages' classes. |
| `src/card.ts`, `src/card.html` | The view of the tool `show` in the chat (MCP Apps): one HTML file with its script inside. |
| `src/kumo/artifacts/` | Cloudflare's Kumo `Artifacts` block, as `npx @cloudflare/kumo add Artifacts` copies it. Do not edit it: copy it again to update it. Lint and format skip it. |
| `scripts/build.ts` | Bundles the web app into `dist/app/` (`app.js`, its chunks and `app.css`), the card view into `dist/card.html`, and the licenses of the inlined packages into `dist/licenses/`. |

- `pnpm build` writes `dist/app/` and `dist/card.html`. `aula-cloud-worker`'s build runs it first and copies the output into its own `dist/`, embeds `dist/card.html` in the Worker, and ships both through `@beff/aula-cloud`.
- It imports `aula-cloud-core` and never `aula-cloud-worker`. The boundary test checks that the client has no import of the Worker.
- The tests are `packages/web-tests/tests/cloud.spec.ts` and `cloud-upgrade.spec.ts`: they run the packed `@beff/aula-cloud` with `aula-cloud dev`.
