// The names of the two hosts of copies. They are the same in each language.
import type { CopyHost } from "../generated/contract.ts";

export const COPY_HOSTS = { github: "GitHub", gitlab: "GitLab" } as const satisfies Readonly<Record<CopyHost, string>>;
