# ADR 15: The CLI checks the versions of the API and method

The [release group](../../.changeset/config.json) includes the CLI, the authoring API, the method and aula-cloud. A video project uses the first three together. A mismatch can make the CLI run the video against a different API from the one its author used. A separately deployed host follows the [build and play contract](36-cloud-v1-build-contract.md).

## Decision

1. **Check before running a repository command.** [oneVersion](../../packages/aula-project/src/versions.ts) reads the `package.json` of `@beff/aula` and `@beff/aula-method` in the first `node_modules/@beff/` from the repository upwards. It compares each version with the version of the running CLI. It uses no network and no cache.
2. **The versions are compared as text.** Two versions are the same only when their text is the same. A package that is not found is not compared.
3. **A difference is an error.** The command does not run: `error[version-mismatch]` gives the three versions and a hint to run `npx -y @beff/aula-cli@latest install`, and the exit code is 1. There is no setting to turn it off.
4. **The npm package `@beff/aula-cli` runs only the program of its own commit.** Its `aula` command ([proxy.ts](../../packages/aula-cli/src/proxy.ts)) runs `aula-<version>` from `PATH`, with the same arguments. When that program is not there, or is the build of another commit, the command does not run: it says where the program is, and the exit code is 1. It downloads nothing. The version is in the name of the program, so projects with different versions work on one computer.
5. **[The program](../../packages/aula-cli/src/program.ts) skips this check when it needs no matching project packages.** `aula install` must be able to repair a mismatch. [aula narrate](32-cloud-narration-made-once-kept-by-cue.md) takes cue inputs without a repository. `--help` and `--version` need no video.
