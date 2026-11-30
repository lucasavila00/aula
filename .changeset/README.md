# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/lonim`, `@beff/lonim-narration` and `@beff/lonim-cli`) are one fixed version group: they always release together with the same version.

To release: run `pnpm changeset version`, merge that PR, then create a GitHub release. The release runs `.github/workflows/publish.yml`, which publishes to npm with OIDC.
