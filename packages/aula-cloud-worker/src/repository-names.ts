// The names of the repositories: a row of the D1 table `repository_names`, keyed by the id of the
// repository. The id is in git, in the links and in `aula.json`, and it never changes; the name is
// what people read, and a rename touches only this row. A repository with no row has its id
// as its name.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine/run-storage";

import type { BindingsCapability } from "./capabilities.ts";
import { cleanName, displayNameOf } from "./names.ts";

/** The stored names of the repositories, by id. */
export async function repositoryNames(
  capabilities: Capabilities<BindingsCapability>,
): Promise<ReadonlyMap<string, string>> {
  const result = await capabilities.bindings.DB.prepare("SELECT repository, name FROM repository_names").all<{
    readonly repository: string;
    readonly name: string;
  }>();
  return new Map(result.results.map(({ repository, name }) => [repository, name]));
}

/** `repositoryNames`, one time for each request. */
export function getRepositoryNamesMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
): Promise<ReadonlyMap<string, string>> {
  return once(capabilities, "repository-names", () => repositoryNames(capabilities));
}

/** Names a repository: a new one, or one that a person renames. */
export async function nameRepository(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  name: string,
): Promise<void> {
  await capabilities.bindings.DB.prepare(
    "INSERT INTO repository_names (repository, name) VALUES (?, ?) ON CONFLICT(repository) DO UPDATE SET name = excluded.name",
  )
    .bind(repository, cleanName(name))
    .run();
}

/** The name that a card shows for a repository: its row, or its id. */
export async function displayRepositoryName(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<string> {
  return displayNameOf(await repositoryNames(capabilities), repository);
}
