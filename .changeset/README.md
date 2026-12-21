# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli`, `@beff/aula-method` and `@beff/aula-cloud`) are one fixed version group: they always release together with the same version. The CLI holds the web player of its version. `@beff/aula-cloud` depends on no player: each build sends the player files that its `aula build` wrote.

Each command of the CLI stops when the three installed versions are different (ADR 15). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`. Write each changeset for the user, in STE100.

## Release

1. Open a "Version packages" PR off `main`, and run `pnpm version-packages` in it: `changeset version`, then the lock file. The owner merges it.
2. The owner publishes a GitHub release with the tag `v<version>`. `.github/workflows/publish.yml` runs `pack-check.sh` and publishes to npm with OIDC. There is no dry run: fix a bad release with a new version.

`packages/dev-scripts/pack-check.sh` builds, packs and checks the four tarballs: no tests or sources, the changelogs, the licenses, an install with an example kit, version skew, the types and `wrangler deploy --dry-run` of the example install of aula-cloud. CI's lint job runs it on each PR.
