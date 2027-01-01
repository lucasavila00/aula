// The button that starts a new run of a build or of a download.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { textErrorsParser } from "./generated/contract.ts";
import { textOfRefusal } from "./refusals.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** Retry of the build or of the download of `run`. It shows `back` again, or the page of the new run. `run` does not change. */
export function RetryButton({
  capabilities,
  strings,
  org,
  run,
  name,
  label,
  back,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  /** The number of the run. */
  readonly run: number;
  /** What it makes again, in the button: `build 118`. Null: the page shows it. */
  readonly name?: string | null | undefined;
  /** The name of the button for a screen reader, when a page has more than one. */
  readonly label?: string | null | undefined;
  /** The page that has the button. Null: the person goes to the page of the new run. */
  readonly back: string | null | undefined;
}) {
  const retry = useAction(capabilities, "/{org}/actions/run/retry", { org });
  const [error, setError] = useState<string | null | undefined>(null);
  return (
    <span className="flex flex-row-reverse flex-wrap items-center justify-end gap-x-3 gap-y-1">
      <Button
        variant="secondary"
        size="sm"
        icon={<ArrowClockwiseIcon size={14} aria-hidden="true" />}
        onClick={() => {
          setError(null);
          void retry.submit(
            { run, back },
            { onError: (refused) => setError(textOfRefusal(strings, textErrorsParser.parse(refused).text)) },
          );
        }}
        loading={retry.pending}
        {...(label == null ? {} : { "aria-label": label })}
      >
        {name == null ? strings.states.retry : fill(strings.states.retryOf, { name })}
      </Button>
      {error != null && (
        <span role="alert" className="text-kumo-danger">
          {error}
        </span>
      )}
    </span>
  );
}
