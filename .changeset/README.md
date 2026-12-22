# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli`, `@beff/aula-method` and `@beff/aula-cloud`) are one fixed version group: they always release together with the same version. The CLI holds the web player of its version. `@beff/aula-cloud` depends on no player: each build sends the player files that its `aula build` wrote.

Each command of the CLI stops when the three installed versions are different (ADR 15). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`. Write each changeset for the user, in STE100.

## Release

1. Open a "Version packages" PR off `main`, and run `pnpm version-packages` in it: `changeset version`, then the lock file. The owner merges it.
2. The owner pushes the tag `v<version>` on a commit of `main`:

   ```bash
   git tag v0.49.0 <commit of main>
   git push origin v0.49.0
   ```

`.github/workflows/publish.yml` does the rest, in this order. It stops at the first step that fails.

| Step | What it does |
| --- | --- |
| Check | The commit is in `main`, the tag is `v` and the version of the four packages, and GitHub has no release of the tag (`release-check.sh`). |
| Program | Builds the `aula` program, packs it and starts it (`pack-program.sh`). |
| Packages | Packs and checks the npm packages (`pack-check.sh`). |
| Image build | Builds the image of aula-cloud, for Linux x64, as CI does (`pnpm build:cloud-image`). |
| Draft | Makes a draft GitHub release with generated notes, the program, its checksum and its build attestation. |
| Image push | Pushes the image of aula-cloud to `ghcr.io/lucasavila00/aula-cloud:<version>`, with its build attestation. |
| npm | Publishes the four packages with OIDC. |
| Release | Publishes the draft. |

There is no dry run: fix a bad release with a new version. When a release stops after the draft, delete the draft. An image that a stopped release pushed can stay: no public release names it.

### The first image

A person can get the image only when its package is public. After the first release that pushes the image, the owner looks at the package one time:

1. Open [the package `aula-cloud`](https://github.com/users/lucasavila00/packages/container/package/aula-cloud) and then **Package settings**.
2. If the package is private, select **Change visibility** and **Public**. GitHub cannot make a public package private again.

[docs/cloud/install.md](../docs/cloud/install.md) is the page for the person who installs the image. The speech server `phonon-native-en` is not published.

The files of a GitHub release:

| File | What is in it |
| --- | --- |
| `aula-<version>-linux-x64.tar.gz` | The program `aula-<version>`, and its licenses in the folder `aula-<version>-licenses` |
| `SHA256SUMS` | The SHA-256 of the `.tar.gz` file, as `sha256sum` writes it |

`packages/dev-scripts/pack-check.sh` builds, packs and checks the four tarballs: no tests or sources, only types in `@beff/aula`, the changelogs, the licenses, an install with an example kit, version skew, the types and `wrangler deploy --dry-run` of the example install of aula-cloud. CI's lint job runs it on each PR.
