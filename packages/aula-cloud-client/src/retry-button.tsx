// The button that starts a new run of a build or a download.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** The button Retry at the run `run`, which a page shows only when it has a `retryRun`. It shows the page `back`, or the page
 * of the new run, while the new run runs. */
export function RetryButton({
  capabilities,
  org,
  run,
  back,
  size,
  quiet,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly run: number;
  readonly back?: string | null | undefined;
  readonly size?: "sm" | null | undefined;
  /** In the head of a card: an icon with the name, and no box. */
  readonly quiet?: boolean | null | undefined;
}) {
  const retry = useAction(capabilities, "/{org}/actions/run/retry", { org });
  return (
    <Button
      {...(quiet === true
        ? { variant: "ghost", icon: <ArrowClockwiseIcon size={14} aria-hidden="true" /> }
        : { variant: "secondary" })}
      {...(size == null ? {} : { size })}
      onClick={() => void retry.submit({ run, back })}
      loading={retry.pending}
    >
      Retry
    </Button>
  );
}
