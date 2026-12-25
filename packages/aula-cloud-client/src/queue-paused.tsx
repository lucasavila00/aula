// The banner of a paused queue: on the page of the queue, and on the page of a build that waits.
import { Banner } from "@cloudflare/kumo";
import { PauseIcon } from "@phosphor-icons/react";

import { DoneBy } from "./done-by.tsx";
import type { DoneBy as By } from "./generated/contract.ts";

export function QueuePaused({ by }: { readonly by: By }) {
  return (
    <Banner
      role="status"
      variant="alert"
      // A long email is cut.
      className="[&_*]:min-w-0"
      icon={<PauseIcon size={16} aria-hidden="true" />}
      description={
        <>
          <DoneBy what="Queue paused" by={by} />
          No new build starts. The builds that run continue.
        </>
      }
    />
  );
}
