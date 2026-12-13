// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export { kit } from "./kit.ts";
// A video or a series gives `theme` (a part of a theme: the colours and the lexicon of the kit) to
// AulaVideo({ theme }) or AulaSeries({ theme }).
export { theme } from "./theme.ts";
export type { BalanceSheet, Row } from "./balance_sheet.ts";
export type { StreamComponent } from "./flows.ts";
export type { Tile } from "./aula.ts";
