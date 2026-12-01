// `@beff/aula-std`: the standard library of aula. The engine (Rust) draws, keeps the clock,
// places the narration and runs the checks. The standard library has the defaults that every
// video has, in TypeScript over the public API (`m`): a project can replace each of them. Kits
// add the opinions of a domain on top. `@beff/aula` ships it as the namespace `std`.
export { card, chapterCard, dockedHeading, NUMBER_GAP } from "./card.ts";
export { theme, type Theme } from "./theme.ts";
