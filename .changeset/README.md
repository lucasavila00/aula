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
| Programs | Builds the `aula` program on each system, packs it and starts it (`pack-program.sh`). |
| Packages | Packs and checks the npm packages (`pack-check.sh`). |
| Draft | Makes a draft GitHub release with generated notes, the programs, their checksums and their build attestations. |
| npm | Publishes the four packages with OIDC. |
| Release | Publishes the draft. |

There is no dry run: fix a bad release with a new version. When a release stops after the draft, delete the draft.

The files of a GitHub release:

| File | What is in it |
| --- | --- |
| `aula-<version>-<system>.tar.gz`, where the system is `linux-x64`, `linux-arm64` or `macos-arm64` | One executable file, `aula-<version>` |
| `SHA256SUMS` | The SHA-256 of each `.tar.gz` file, as `sha256sum` writes it |

`packages/dev-scripts/pack-check.sh` builds, packs and checks the four tarballs: no tests or sources, the changelogs, the licenses, an install with an example kit, version skew, the types and `wrangler deploy --dry-run` of the example install of aula-cloud. CI's lint job runs it on each PR.
