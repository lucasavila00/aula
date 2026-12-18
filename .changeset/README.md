# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli` and `@beff/aula-method`) are one fixed version group: they always release together with the same version.

Each command of the CLI stops when the three installed versions are different (ADR 15). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`. Write each changeset for the user, in STE100.

## Release

1. Open a "Version packages" PR off `main`, and run `pnpm changeset version` in it. The owner merges it.
2. The owner publishes a GitHub release with the tag `v<version>`. `.github/workflows/publish.yml` runs `pack-check.sh` and publishes to npm with OIDC. There is no dry run: fix a bad release with a new version.

`packages/dev-scripts/pack-check.sh` builds, packs and checks the three tarballs: no tests or sources, the changelogs, the licenses, an install with an example kit, version skew and the types. CI's lint job runs it on each PR.
