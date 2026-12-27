// The link of a draft, by its name.
import type { Capabilities } from "@beff/diy";
import { Link } from "@cloudflare/kumo";
import { Link as InertiaLink } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** The name of a draft, as the link of its page. */
export function DraftLink({
  capabilities,
  address,
  branch,
  name,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly branch: string;
  readonly name: string;
}) {
  return (
    <Link
      variant="plain"
      // Above the link of the whole row (`WHOLE_ROW`).
      className="relative"
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/projects/{address}/drafts/{...branch}"
          params={{ address, branch }}
        />
      }
    >
      {name}
    </Link>
  );
}
