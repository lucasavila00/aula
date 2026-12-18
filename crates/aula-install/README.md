# aula-install

<!-- cargo-rdme start -->

The plan of `aula install` (#1758): the lockfile of the package manager, the `tsconfig.json` of
a new folder, and the links of the skills of `@beff/aula-method`. It reads through the engine's
`files` import (`Files`) and writes nothing: the TypeScript side applies each effect.

It is a separate crate because the plan is logic, not I/O: TypeScript keeps the child process
of a package manager and the file changes (`effects.ts`), and the engine gives the plan as
`install-packages` and `install-skills`.

<!-- cargo-rdme end -->
