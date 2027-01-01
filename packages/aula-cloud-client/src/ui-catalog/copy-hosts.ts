// The names of the two hosts of copies, and the words of their pages. They are the same in each language.
import type { CopyHost } from "../generated/contract.ts";

export const COPY_HOSTS = { github: "GitHub", gitlab: "GitLab" } as const satisfies Readonly<Record<CopyHost, string>>;

/** The place of the deploy keys, its button, and what to select. */
export const KEY_WORDS = {
  github: { keys: "Deploy keys", add: "Add deploy key", write: "Allow write access" },
  gitlab: { keys: "Deploy keys", add: "Add new key", write: "Grant write permissions to this key" },
} as const satisfies Readonly<Record<CopyHost, unknown>>;

/** The place where a key gets the right to push to `main`. GitHub needs none: GitLab protects `main` of each new project. */
export const PUSH_WORDS = {
  github: null,
  gitlab: { rules: "Branch rules", main: "main", push: "Allowed to push and merge" },
} as const satisfies Readonly<Record<CopyHost, unknown>>;
