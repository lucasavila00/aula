// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// A project gives `theme` to defineProject({ id: "example-kit", theme }), and `lexicon` (one table
// for each provider of voices) to defineProject({ id: "example-kit", lexicon }), or spreads each table into its own.
export { theme } from "./palette.ts";
export { lexicon } from "./lexicon.ts";
