# ADR 35: All React code of aula has one set of rules and one build

This is for the player, the aula-cloud web app, their shared packages and the stories.

| Subject | Rule |
| --- | --- |
| Lint | One React profile in `oxlint.config.ts`, for every file of `packages/`. |
| Effects | No React effect. The one exception is `packages/aula-player/src/pages/dom-effects.ts`, for what the DOM cannot do with props. |
| Context | No React context of aula. A component gets the [capabilities](19-capabilities-are-io.md) that it uses in its prop `capabilities`, and reads its props in the parameter. |
| Memory of values | No `useMemo`, `useCallback` or `memo`. The React Compiler does it. |
| Build | Vite with the React Compiler, from the shared plugin of `aula-ui/web-build`. |

The vendored code of Cloudflare's Kumo (`packages/aula-cloud-client/src/kumo/`) is the only exception: the rules, the formatter and the compiler leave it out. aula changes it only for what the app needs.

A change of the UI goes through the Storybook and its pictures before the merge.
