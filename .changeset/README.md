# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli` and `@beff/aula-method`) are one fixed version group: they always release together with the same version.

To release: run `pnpm changeset version` in a PR, merge that PR, then publish a GitHub release with the tag `v<version>`. The release runs `.github/workflows/publish.yml`, which publishes to npm with OIDC. Refer to [Releases](../docs/agents/development.md#releases).
