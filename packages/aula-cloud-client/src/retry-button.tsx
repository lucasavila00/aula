// The button that starts a new run of a build or of a download.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { RunRow } from "./generated/contract.ts";

/** Retry of the build or of the download of `run`. It opens the page of the new run, and `run` does not change. */
export function RetryButton({
  capabilities,
  run: { org, run, kind, id },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Pick<RunRow, "org" | "run" | "kind" | "id">;
}) {
  const retry = useAction(capabilities, "/{org}/actions/run/retry", { org });
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<ArrowClockwiseIcon size={14} aria-hidden="true" />}
      onClick={() => void retry.submit({ run })}
      loading={retry.pending}
    >
      Retry {kind} {id}
    </Button>
  );
}
