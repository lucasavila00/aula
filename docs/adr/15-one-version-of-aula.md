# ADR 15: The three aula packages have one version

## Context

`@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` are released together, in one fixed version group. A project can install them at different versions, for example when it updates one package only. Then the CLI runs the code of a video on an API of another version, and the skill has rules of another version. The errors that this gives do not say the cause ([#1651](https://github.com/lucasavila00/aula/issues/1651)).

## Decision

1. **Each command checks the versions first, on each run.** `oneVersion` (`packages/aula-project/src/versions.ts`) reads the `package.json` of `@beff/aula` and `@beff/aula-method` in the first `node_modules/@beff/` from the repository upwards. It compares each version with the version of the running CLI. It uses no network and no cache.
2. **The versions are compared as text.** Two versions are the same only when their text is the same. A package that is not found is not compared.
3. **A difference is an error.** The command does not run: `error[version-mismatch]` gives the three versions and a hint to run `npx -y @beff/aula-cli@latest install`, and the exit code is 1. There is no setting to turn it off.
4. **`--help` and `--version` still print.** They need no video, so the person can see the version of the CLI.

## Rejected options

- **A warning:** the command runs on the wrong code, and an agent reads past a warning.
- **A check once a day:** a project that changes its install between two checks runs with different versions.
- **A setting to turn it off:** there is no good use for different versions, and a setting that is on hides the cause of the next error.

## Consequences

A project with different versions cannot run any command until it installs the three at one version. A source checkout of aula has one version for its three packages, so it needs no special case. The check reads two small files on each run.
