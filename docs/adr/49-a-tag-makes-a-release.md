# ADR 49: A pushed tag makes a release

A release starts in one way: a pushed tag `v<version>` on a commit of `main`. [The workflow](../../.github/workflows/publish.yml) then builds, checks and publishes all of it: the packages on npm, the images and the notes on GitHub.

- **Only the owner decides to release.** An agent pushes a tag only when the owner asks for that release.
- **Nobody publishes a part by hand**, not to npm and not on the GitHub website.
- The tag has the version of the packages in its commit, and the version is newer than each released one. If not, nothing is published.
- **A pushed tag never moves and is never used again.** A bad release is fixed with a new version.
- The program is on npm before the package that starts it. The notes on GitHub come last.
- There is no test release. CI builds the same files on a pull request that changes them, and on `main`.

[The release steps](../../.changeset/README.md#release) have the commands.
