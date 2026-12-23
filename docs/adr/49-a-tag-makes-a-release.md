# ADR 49: a pushed tag makes a release

## Decision

A release starts in one way: a pushed tag `v<version>` on a commit of `main`. The workflow `.github/workflows/publish.yml` then does the rest: it builds, checks and publishes everything that a release has.

Nobody publishes a part of a release by hand: not to npm, and not on the GitHub website.

| Rule | How |
| --- | --- |
| The tag is `v` and the version of the npm packages in its commit | The workflow checks it first. If it is wrong, nothing is published. |
| The commit is in `main` | The same check. |
| A version is released one time | The same check: the version must be newer than all that npm and GitHub have, and ghcr.io must not have it. |
| The GitHub release is public only at the end | It is a draft until the npm packages are published. |
| All places have the same version | The last job checks npm, GitHub and ghcr.io. |
| A bad release is fixed with a new version | A pushed tag never moves, and is never used again. |

The owner decides when to release. An agent pushes a tag only when the owner asks for that release.

## Why

- The files of a release come from one commit, and CI builds them. Files from a computer can be different.
- The order matters. The proxy on npm starts the program of GitHub Releases, so the program must be there first.
- A tag is one command, and git keeps it. The release has no steps on a website that a person can forget.

## Consequences

- There is no dry run. CI builds and checks the same files on each pull request.
- A tag that is pushed by mistake can publish a release. So only a tag that starts with `v` and has the correct version passes the check.

[The release steps](../../.changeset/README.md#release) have the commands and what each step makes.
