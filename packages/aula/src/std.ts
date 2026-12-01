// The standard library, as `@beff/aula` ships it: the namespace `std` of index.ts. Its source is
// the private package `@beff/aula-std` (packages/aula-std), which imports `@beff/aula` like a
// kit. This file imports it by its path, so the two packages have no dependency cycle. The build
// compiles its modules into `dist/std/` (scripts/dist.ts).
export * from "../../aula-std/src/index.ts";
