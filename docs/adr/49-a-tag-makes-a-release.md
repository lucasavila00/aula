# ADR 49: a pushed tag makes a release

## Decision

A release starts in one way: a pushed tag `v<version>` on a commit of `main`. The workflow `.github/workflows/publish.yml` then does the rest: it builds, checks and publishes everything that a release has.

Nobody publishes a part of a release by hand: not to npm, and not on the GitHub website.

| Rule | How |
| --- | --- |
| The tag is `v` and the version of the npm packages in its commit | The workflow checks it first. If it is wrong, nothing is published. |
| The commit is in `main` | The same check. |
| A version is released one time | The same check: the version must be newer than all that npm and GitHub have, and ghcr.io must not have it. |
| `@beff/aula-cli` is on npm only when its program is there | The packages of the program are published first ([ADR 15](15-one-version-of-aula.md)). |
| The GitHub release says that the rest is there | It is made last. It has only the notes. |
| A job that failed can run again | It skips a version that npm has. |
| All places have the same version | The last job checks npm, GitHub and ghcr.io. |
| A bad release is fixed with a new version | A pushed tag never moves, and is never used again. |

The owner decides when to release. An agent pushes a tag only when the owner asks for that release.

## Why

- The files of a release come from one commit, and CI builds them. Files from a computer can be different.
- npm is the one place of the program. A person and aula-cloud get the same file, with the integrity and the provenance of npm.
- The order matters. A person who installs `@beff/aula-cli` before its program is on npm gets no program.
- A tag is one command, and git keeps it. The release has no steps on a website that a person can forget.

## Consequences

- There is no dry run. CI builds and checks the same files on each pull request.
- A tag that is pushed by mistake can publish a release. So only a tag that starts with `v` and has the correct version passes the check.

[The release steps](../../.changeset/README.md#release) have the commands and what each step makes.
