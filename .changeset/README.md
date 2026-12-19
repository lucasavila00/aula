# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli`, `@beff/aula-method`, `@beff/aula-player` and `@beff/aula-cloud`) are one fixed version group: they always release together with the same version. `@beff/aula-player` is the web player of that version, and `@beff/aula-cloud`'s published manifest depends on the player of its own version: `deploy` copies its hosted files. The Worker gets the player of each aula version from npm the first time a site needs it.

Each command of the CLI stops when the three installed versions are different (ADR 15). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`. Write each changeset for the user, in STE100.

## Release

1. Open a "Version packages" PR off `main`, and run `pnpm version-packages` in it: `changeset version`, then the lock file. The owner merges it.
2. The owner publishes a GitHub release with the tag `v<version>`. `.github/workflows/publish.yml` runs `pack-check.sh` and publishes to npm with OIDC. There is no dry run: fix a bad release with a new version.

`packages/dev-scripts/pack-check.sh` builds, packs and checks the five tarballs: no tests or sources, the changelogs, the licenses, an install with an example kit, version skew, the types, the player's template and `aula-cloud init` and `deploy --dry-run`. CI's lint job runs it on each PR.
