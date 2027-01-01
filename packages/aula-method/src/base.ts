// The theme part of the method (#1402, #1433): `method` gives the rules of the method and which cards the narrator
// speaks (docs/adr/85-item-0-is-the-card.md), as the
// theme part that a project's `theme.ts` exports as its default. Each style
// field has its default in `m.theme` (AGENTS.md). A project writes `export default method` one time,
// in its `theme.ts`, for all its videos.
import type { RuleOptionsOf, ThemePart } from "@beff/aula";

import { rules } from "./rules/index.ts";

declare module "@beff/aula" {
  interface RuleOptions extends RuleOptionsOf<typeof rules> {}
}

/** The theme of the method: the rules of the method, and the narration: the narrator speaks the title of the video, and not
 * the headings of the chapters. Give it in the project's `theme.ts`
 * (`export default method`), or merge a part over it to change a rule or add one:
 * `m.mergeTheme(method, { rules: { "slow-move": "off" } })`. */
export const method = {
  rules,
  narration: { speakTitle: true, speakHeadings: false },
} satisfies ThemePart;
