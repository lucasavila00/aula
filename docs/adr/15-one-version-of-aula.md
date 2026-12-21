# ADR 15: The CLI checks the versions of the API and method

The [release group](../../.changeset/config.json) includes the CLI, the authoring API, the method and aula-cloud. A video project uses the first three together. A mismatch can make the CLI run the video against a different API from the one its author used. A separately deployed host follows the [build and play contract](36-cloud-v1-build-contract.md).

## Decision

1. **Each command checks the versions first, on each run.** `oneVersion` (`packages/aula-project/src/versions.ts`) reads the `package.json` of `@beff/aula` and `@beff/aula-method` in the first `node_modules/@beff/` from the repository upwards. It compares each version with the version of the running CLI. It uses no network and no cache.
2. **The versions are compared as text.** Two versions are the same only when their text is the same. A package that is not found is not compared.
3. **A difference is an error.** The command does not run: `error[version-mismatch]` gives the three versions and a hint to run `npx -y @beff/aula-cli@latest install`, and the exit code is 1. There is no setting to turn it off.
4. **`--help` and `--version` still print.** They need no video, so the person can see the version of the CLI.
