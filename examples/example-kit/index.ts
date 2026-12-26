// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter imports it
// with a relative path and writes `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// The `theme.ts` of a repository gives `theme`, the colours and the lexicon of the kit, to each video.
export { theme } from "./theme.ts";
