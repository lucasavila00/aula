// The link of a draft, by its name.
import type { Capabilities } from "@beff/diy";
import { Link } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { Marked } from "./marked.tsx";

/** The name of a draft, as the link of its page. */
export function DraftLink({
  capabilities,
  org,
  address,
  branch,
  name,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly branch: string;
  readonly name: string;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <Link
      variant="plain"
      // Above the link of the whole row (`WHOLE_ROW`).
      className="relative"
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/{org}/projects/{address}/drafts/{...branch}"
          params={{ org, address, branch }}
        />
      }
    >
      <Marked text={name} words={words} />
    </Link>
  );
}
