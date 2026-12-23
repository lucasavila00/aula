# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli` and `@beff/aula-method`) are one fixed version group: they always release together with the same version. The CLI holds the web player of its version.

Each command of the CLI stops when the three installed versions are different (ADR 15). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`. Write each changeset for the user, in STE100.

## Release

1. Open a "Version packages" PR off `main`, and run `pnpm version-packages` in it: `changeset version`, the version of the image in `compose.yaml`, then the lock file. The owner merges it.
2. The owner pushes the tag `v<version>` on a commit of `main`:

   ```bash
   git tag v0.49.0 <commit of main>
   git push origin v0.49.0
   ```

`.github/workflows/publish.yml` does the rest, in this order. It stops at the first step that fails.

| Step | What it does |
| --- | --- |
| Check | The commit is in `main`, the tag is `v` and the version of the three packages, and the version is newer than each version on npm and each GitHub release. ghcr.io has no image of it (`release-check.sh`). |
| Engine | Builds the engine components one time, for all the steps below. |
| Programs | Builds and packs the `aula` program for each system (`pack-program.sh`), and starts those for Linux. Linux builds the one for macOS too, and `macos-test.yml` tests it on a Mac each day, on `main`. |
| Packages | Packs and checks the npm packages (`pack-check.sh`). |
| Image build | Builds the image of aula-cloud, for Linux x64, as CI does (`pnpm build:cloud-image`). |
| Draft | Makes a draft GitHub release with generated notes, the programs, their checksums and their build attestations. |
| Image push | Pushes the image of aula-cloud to `ghcr.io/lucasavila00/aula-cloud:<version>`, with its build attestation. |
| npm | Publishes the three packages with OIDC. |
| Release | Publishes the draft. |
| Last check | npm, GitHub and ghcr.io have this version, and npm has it from the commit of the tag (`release-versions-check.ts`). It tries again for about 7 minutes. |

There is no dry run: fix a bad release with a new version. When a release stops after the draft, delete the draft. An image that a stopped release pushed can stay: no public release names it.

### When the last check is red

The release is public, but one place is different. The log names each difference.

1. If the log shows a network error, or a place was only slow, run the failed job again.
2. If a difference stays, make a new version. Do not move the tag, and do not publish the missing part by hand.

### The first image

A person can get the image only when its package is public. After the first release that pushes the image, the owner looks at the package one time:

1. Open [the package `aula-cloud`](https://github.com/users/lucasavila00/packages/container/package/aula-cloud) and then **Package settings**.
2. If the package is private, select **Change visibility** and **Public**. GitHub cannot make a public package private again.

[docs/cloud/install.md](../docs/cloud/install.md) is the page for the person who installs the image. The speech server [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en) has its own repository and image.

The files of a GitHub release:

| File | What is in it |
| --- | --- |
| `aula-<version>-<system>.tar.gz`, where the system is `linux-x64`, `linux-arm64` or `macos-arm64` | The program `aula-<version>`, and its licenses in the folder `aula-<version>-licenses` |
| `SHA256SUMS` | The SHA-256 of each `.tar.gz` file, as `sha256sum` writes it |

`packages/dev-scripts/pack-check.sh` builds, packs and checks the three tarballs: no tests or sources, only types in `@beff/aula`, the changelogs, the licenses, an install with an example kit, version skew and the types. CI's lint job runs it on each PR.
