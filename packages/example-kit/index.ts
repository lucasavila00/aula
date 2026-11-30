// The example kit: one namespace object, `kit`, like `m` of @beff/lonim. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// The theme module of the lonim config (package.json "lonim".theme) exports `theme`.
export { theme } from "./palette.ts";
