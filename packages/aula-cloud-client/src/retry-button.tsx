// The button that does the work of a job again.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** The button Retry of the job `job`, which a page shows only when it has a `retryJob`. It shows the page `back`, or the page
 * of the new job, while the new job runs. */
export function RetryButton({
  capabilities,
  org,
  job,
  back,
  size,
  quiet,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly job: number;
  readonly back?: string | null | undefined;
  readonly size?: "sm" | null | undefined;
  /** In the head of a card: an icon with the name, and no box. */
  readonly quiet?: boolean | null | undefined;
}) {
  const retry = useAction(capabilities, "/{org}/actions/job/retry", { org });
  return (
    <Button
      {...(quiet === true
        ? { variant: "ghost", icon: <ArrowClockwiseIcon size={14} aria-hidden="true" /> }
        : { variant: "secondary" })}
      {...(size == null ? {} : { size })}
      onClick={() => void retry.submit({ job, back })}
      loading={retry.pending}
    >
      Retry
    </Button>
  );
}
