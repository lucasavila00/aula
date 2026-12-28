// The annotations and the steps of a run. They are one part, as an error opens its line in the log.
import type { Capabilities } from "@beff/diy";
import { useState, useSyncExternalStore } from "react";

import { Annotations } from "./annotations.tsx";
import { linesOfErrors, logStore, stepsOf } from "./run-log.ts";
import { RunSteps, type LogTarget } from "./run-steps.tsx";
import type { CloudInertiaCapability, HttpCapability } from "./capabilities.ts";
import type { RunDetail, Finding, ShownWarnings } from "./generated/contract.ts";
import { isActive } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";

/** It loads the page again while the run waits or runs. Give it the number of the run as its `key`. */
export function RunReport({
  capabilities,
  run,
  commit,
  codeMode,
  errors,
  warnings,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | HttpCapability>;
  readonly run: RunDetail;
  /** Its commit, for the links to the files. */
  readonly commit: string;
  readonly codeMode: boolean;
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
      {(isActive(run) || shown.behind) && <ReloadWhileBuilding onReloaded={log.more} />}
      <Annotations
        capabilities={capabilities}
        run={{ ...run, commit }}
        codeMode={codeMode}
        errors={errors}
        warnings={warnings}
        lines={linesOfErrors(steps, errors)}
        onLine={(line) => {
          const step = steps.find(({ lines }) => lines.some(({ number }) => number === line));
          if (step != null) choose(step.name, true);
          setTarget({ line, turn: (target?.turn ?? 0) + 1 });
        }}
      />
      {/* A refused run ran no step. */}
      {run.state !== "refused" && steps.length > 0 && (
        <RunSteps run={run} steps={steps} chosen={chosen} onChoose={choose} target={target} />
      )}
    </>
  );
}
