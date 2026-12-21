# ADR 35: One React approach for all of aula's own React code

## Decision

All of aula's own React code follows one set of rules and one build. This covers the player's React part (`packages/aula-player/src/pages/`), the aula-cloud web app (`packages/aula-cloud-client/src/`), their shared React packages, and the stories of `packages/aula-storybook`.

| Aspect             | Rule                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint               | One React profile in `oxlint.config.ts`: the recommended `eslint-plugin-react` rules (with `jsx-runtime`), the `recommended-latest` rules of `eslint-plugin-react-hooks` (rules of hooks and of the React Compiler), and the recommended `eslint-plugin-jsx-a11y` rules. |
| Effects            | No React effects. The one exception is the player's `packages/aula-player/src/pages/dom-effects.ts`, which holds the DOM hooks that React cannot do with props.                                                                                                          |
| Context            | No React context of aula. A component gets the DIY capabilities that it uses as a `capabilities` prop. It destructures its props in the parameter: `({ capabilities, title }: PageProps & { readonly capabilities: Capabilities<…> })`.                                  |
| Manual memoization | No manual `useMemo`, `useCallback` or `memo`. The React Compiler memoizes the code.                                                                                                                                                                                      |
| Build              | Vite with the React Compiler, through the shared plugin setup of `aula-engine/web`. The plugin compiles every `.ts` and `.tsx` file of `packages/`; a Vite build passes it no list. All React builds copy the one Tailwind stylesheet of `aula-ui`.                      |

Vendored code is the only exception: Cloudflare's Kumo blocks in `packages/aula-cloud-client/src/kumo/` are `kumo add` copies with aula's patches on top. Lint and format ignore them, and the React Compiler does not compile them.

The React lint profile of `oxlint.config.ts` checks every file of `packages/`. A new React file or package needs no change to `oxlint.config.ts`; a new Vite build calls the shared React Compiler plugin.

## Why

The player and the aula-cloud web app are one codebase in one language with one React version. Two profiles would let them drift: a rule added to one would not check the other, and a component moved between them would change its behavior. The React Compiler needs the whole source of a component to memoize it well, and the hooks rules check what the compiler expects. One rule set and one compiler configuration make a React component work the same way wherever it lives.

Vendored Kumo code is not aula's code. aula patches it only for what the app needs, such as the Archive dialog and the labels. Rewriting it to satisfy the React rules would make it aula's code to keep.

## Consequences

- Effects, context and manual memoization are errors in all aula React code, including new React packages and Storybook stories.
- The Storybook renders the app's own components and stylesheet, so an edit shows there without a release or deploy.
- A UI change goes through Storybook and its stills before it is merged.
