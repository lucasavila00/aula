// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter imports it
// with a relative path and writes `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// A video or a playlist gives `theme` (a part of a theme: the colours and the lexicon of the kit) to
// AulaVideo({ theme }) or AulaPlaylist({ theme }).
export { theme } from "./theme.ts";
