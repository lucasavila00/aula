# ADR 15: The CLI checks the versions of the API and method

The [release group](../../.changeset/config.json) includes the CLI, the authoring API and the method. A video project uses the three together. A mismatch can make the CLI run the video against a different API from the one its author used. A separately deployed host follows the [build and play contract](36-cloud-v1-build-contract.md).

## Decision

1. **Check before running a repository command.** [oneVersion](../../packages/aula-project/src/versions.ts) reads the `package.json` of `@beff/aula` and `@beff/aula-method` in the first `node_modules/@beff/` from the repository upwards. It compares each version with the version of the running CLI. It uses no network and no cache.
2. **The versions are compared as text.** Two versions are the same only when their text is the same. A package that is not found is not compared.
3. **A difference is an error.** The command does not run: `error[version-mismatch]` gives the three versions and a hint to run `npx -y @beff/aula-cli@latest install`, and the exit code is 1. There is no setting to turn it off.
4. **npm installs the program of the version.** `@beff/aula-cli` has one optional dependency for each system: the package with its program, at the exact same version. Each one gives its system in `os` and `cpu`, so npm installs only that of the computer. The `aula` command ([proxy.ts](../../packages/aula-cli/src/proxy.ts)) finds the package as Node finds each package, and its process becomes the program. It looks in no other place and downloads nothing. When the package is not there, it says what to run, and the exit code is 1. Each `node_modules` has its own program, so projects with different versions work on one computer.
5. **[The program](../../packages/aula-cli/src/program.ts) skips this check when it needs no matching project packages.** `aula install` must be able to repair a mismatch. [aula narrate](32-the-host-makes-the-speech-once.md) takes a list of sentences without a repository. `--help` and `--version` need no video.
