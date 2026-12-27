// The button that builds a commit again.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** The button Retry, which a page shows only when its commit is `retryable`: a new build of the commit, or its first
 * one. It shows the page `back`, or the page of the new build, while the build runs. */
export function RetryButton({
  capabilities,
  space,
  address,
  commit,
  back,
  size,
  quiet,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  readonly commit: string;
  readonly back?: string | null | undefined;
  readonly size?: "sm" | null | undefined;
  /** In the head of a card: an icon with the name, and no box. */
  readonly quiet?: boolean | null | undefined;
}) {
  const retry = useAction(capabilities, "/{space}/actions/build/retry", { space });
  return (
    <Button
      {...(quiet === true
        ? { variant: "ghost", icon: <ArrowClockwiseIcon size={14} aria-hidden="true" /> }
        : { variant: "secondary" })}
      {...(size == null ? {} : { size })}
      onClick={() => void retry.submit({ address, commit, back })}
      loading={retry.pending}
    >
      Retry
    </Button>
  );
}
