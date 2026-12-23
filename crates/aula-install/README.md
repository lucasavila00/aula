# aula-install

<!-- cargo-rdme start -->

The plan of `aula install` (#1758): the lockfile of the package manager, the `package.json`,
the `.gitignore` and the `tsconfig.json` of a new folder, and the links of the skills of
`@beff/aula-method`. It reads through `Files` and writes nothing.

It is a separate crate because the plan is logic, not I/O: the aula program (`crates/aula-cli`)
has the child process of the package manager and the changes of the files.

<!-- cargo-rdme end -->
