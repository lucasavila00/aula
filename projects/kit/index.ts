// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// The theme module of the aula config (package.json "aula".theme) exports `theme`.
export { theme } from "./palette.ts";
