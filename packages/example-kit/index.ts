// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// A project gives `theme` to defineProject({ music: false, theme }), and spreads `lexicon` into its own:
// defineProject({ music: false, lexicon: { ...lexicon } }).
export { theme } from "./palette.ts";
export { lexicon } from "./lexicon.ts";
