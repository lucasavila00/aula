# aula-old-build-files

<!-- cargo-rdme start -->

Deletes the files of old Rust builds from `target/` of this repository.

Cargo puts each build of a crate in its own folder, `build/<package>/<hash>/`. The hash changes with the
dependencies, their features and the options of the compiler. Cargo never deletes the folder of the old hash.

`pnpm check:static` (packages/dev-scripts/check-static.ts) runs this program after its last Cargo command, so
each push runs it. CI does not: its cache of `target/` has rules of its own. There is no command to learn and no
setting.

What stays:

- the newest build of each library, program, test and document of our crates;
- each build that one of these uses, directly or through other crates.

The rest goes, and so do the old folders of `incremental/`. A crate, a test or a program whose source file is no
longer there does not count as ours.

To find what a build uses, the program reads the fingerprints of Cargo (`build/<package>/<hash>/fingerprint/`).
Their format is internal to Cargo, and `rust-toolchain.toml` fixes the version of Cargo. When the format is another
one, the program stops with an error and deletes nothing, and the test of this crate fails.

While a Cargo command builds in `target/`, the program deletes nothing. It holds Cargo's own lock, so a build that
starts later waits for it.

<!-- cargo-rdme end -->
