// The button that builds a commit again.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** Why Retry is disabled. The build that runs can be a newer one than the build of the page. */
const RETRY_LATER = "A build of this commit is not finished yet.";

/** The button Retry: a new build of the commit, or its first one. It shows the page `back`, or the page of the new
 * build, while the build runs. */
export function RetryButton({
  capabilities,
  address,
  commit,
  back,
  retryable,
  size,
  quiet,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly commit: string;
  readonly back?: string | null | undefined;
  readonly retryable: boolean;
  readonly size?: "sm" | null | undefined;
  /** In the head of a card: an icon with the name, and no box. */
  readonly quiet?: boolean | null | undefined;
}) {
  const retry = useAction(capabilities, "/actions/build/retry");
  return (
    <Button
      {...(quiet === true
        ? { variant: "ghost", icon: <ArrowClockwiseIcon size={14} aria-hidden="true" /> }
        : { variant: "secondary" })}
      {...(size == null ? {} : { size })}
      onClick={() => void retry.submit({ address, commit, back })}
      loading={retry.pending}
      disabled={!retryable}
      title={retryable ? undefined : RETRY_LATER}
    >
      Retry
    </Button>
  );
}
