// The buttons of a build that waits or runs.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon, StopIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { BuildRow } from "./generated/contract.ts";

/** The buttons Stop and Restart. Stop shows the page `back`. A build of an archived project can only stop. */
export function StopAndRestart({
  capabilities,
  build: { address, commit, n },
  archived,
  back,
  after,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly build: Pick<BuildRow, "address" | "commit" | "n">;
  readonly archived: boolean;
  readonly back: string;
  /** The page after Restart. Null: the page of the new build. */
  readonly after?: string | null | undefined;
}) {
  const stop = useAction(capabilities, "/actions/build/stop");
  const restart = useAction(capabilities, "/actions/build/restart");
  const pending = stop.pending || restart.pending;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={<StopIcon size={14} aria-hidden="true" />}
        loading={stop.pending}
        disabled={pending}
        onClick={(event) => {
          event.stopPropagation();
          void stop.submit({ address, commit, n, back });
        }}
      >
        Stop
      </Button>
      {!archived && (
        <Button
          variant="secondary"
          size="sm"
          icon={<ArrowClockwiseIcon size={14} aria-hidden="true" />}
          loading={restart.pending}
          disabled={pending}
          onClick={(event) => {
            event.stopPropagation();
            void restart.submit({ address, commit, n, back: after });
          }}
        >
          Restart
        </Button>
      )}
    </>
  );
}
