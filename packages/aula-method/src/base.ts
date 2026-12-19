// The theme part of the method (#1402, #1433): `method` gives the rules of the method, as the
// theme part that a repository's `theme.ts` exports as its default. It gives only `rules`: each style
// field has its default in `m.theme` (AGENTS.md). A repository writes `export default method` one time,
// in its `theme.ts`, for all its videos.
import type { RuleOptionsOf, ThemePart } from "@beff/aula";

import { rules } from "./rules/index.ts";

declare module "@beff/aula" {
  interface RuleOptions extends RuleOptionsOf<typeof rules> {}
}

/** The theme of the method: the rules of the method. Give it in the repository's `theme.ts`
 * (`export default method`), or merge a part over it to change a rule or add one:
 * `m.mergeTheme(method, { rules: { "slow-move": "off" } })`. */
export const method = { rules } satisfies ThemePart;
