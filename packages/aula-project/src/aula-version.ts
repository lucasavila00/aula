// The CLI and the project's @beff/aula must be the same version: a mixed setup fails in the
// browser with a missing export. There is no compatibility table — only an exact match.

import { wrongArgument } from "./diagnostics.ts";

/** Throws when `cli` (the @beff/aula the CLI was built with) and `project` (the one the project
 * folder resolves) differ. The message names both versions and says to align them. */
export function requireMatchingAulaVersion(cli: string, project: string): void {
  if (cli === project) return;
  throw wrongArgument(
    `the CLI's @beff/aula is ${cli}, but the project has @beff/aula ${project}`,
    "align the versions: install the same version of @beff/aula and @beff/aula-cli",
  );
}
