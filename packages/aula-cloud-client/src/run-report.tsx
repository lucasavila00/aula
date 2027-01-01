// The annotations and the steps of a run. They are one part, as an error opens its line in the log.
import type { Capabilities } from "@beff/diy";
import { useState, useSyncExternalStore } from "react";

import { Annotations } from "./annotations.tsx";
import { linesOfErrors, logStore, stepsOf } from "./run-log.ts";
import { RunSteps, type LogTarget } from "./run-steps.tsx";
import type { CloudInertiaCapability, FetchCapability } from "./capabilities.ts";
import type { RunDetail, ShownWarnings } from "./generated/contract.ts";
import type { Finding } from "aula-contract";
import { isActive } from "./page-texts.ts";
import { ReloadPage } from "./reload-page.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** It loads the page again while the run waits or runs. Give it the number of the run as its `key`. */
export function RunReport({
  capabilities,
  strings,
  run,
  commit,
  errors,
  warnings,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | FetchCapability>;
  readonly run: RunDetail;
  /** Its commit, for the links to the files. */
  readonly commit: string;
  readonly errors: readonly Finding[];
  readonly warnings: ShownWarnings;
}) {
  const [log] = useState(() => logStore(capabilities, run.log));
  const shown = useSyncExternalStore(log.subscribe, log.shown);
  /** The steps that the person opened or closed. The page decides for the others. */
  const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
  const [target, setTarget] = useState<LogTarget | null | undefined>(null);
  const steps = stepsOf(shown);
  const choose = (step: string, open: boolean): void => setChosen({ ...chosen, [step]: open });
  return (
    <>
      {/* After the end of the run too, when the page does not have its last lines. */}
      {(isActive(run) || shown.behind) && <ReloadPage every="building" onReloaded={log.more} />}
      <Annotations
        capabilities={capabilities}
        strings={strings}
        run={{ ...run, commit }}
        errors={errors}
        warnings={warnings}
        lines={linesOfErrors(steps, errors)}
        onLine={(line) => {
          const step = steps.find(({ lines }) => lines.some(({ number }) => number === line));
          if (step != null) choose(step.name, true);
          setTarget({ line, turn: (target?.turn ?? 0) + 1 });
        }}
      />
      {steps.length > 0 && (
        <RunSteps strings={strings} run={run} steps={steps} chosen={chosen} onChoose={choose} target={target} />
      )}
    </>
  );
}
