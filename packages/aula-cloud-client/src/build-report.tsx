// The annotations and the steps of a build, in code mode. They are one part, as an error opens its line in the log.
import type { Capabilities } from "@beff/diy";
import { useState, useSyncExternalStore } from "react";

import { Annotations } from "./annotations.tsx";
import { linesOfErrors, logStore, stepsOf } from "./build-log.ts";
import { BuildSteps, type LogTarget } from "./build-steps.tsx";
import type { CloudInertiaCapability, HttpCapability } from "./capabilities.ts";
import type { BuildDetail, Finding, ShownWarnings } from "./generated/contract.ts";
import { isActive } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";

/** It loads the page again while the build runs. Give it the id of the build as its `key`. */
export function BuildReport({
  capabilities,
  build,
  errors,
  warnings,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | HttpCapability>;
  readonly build: BuildDetail;
  readonly errors: readonly Finding[];
  readonly warnings: ShownWarnings;
}) {
  const [log] = useState(() => logStore(capabilities, build.log));
  const shown = useSyncExternalStore(log.subscribe, log.shown);
  /** The steps that the person opened or closed. The page decides for the others. */
  const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
  const [target, setTarget] = useState<LogTarget | null | undefined>(null);
  const steps = stepsOf(shown);
  const choose = (step: string, open: boolean): void => setChosen({ ...chosen, [step]: open });
  return (
    <>
      {/* After the end of the build too, when the page does not have its last lines. */}
      {(isActive(build) || shown.behind) && <ReloadWhileBuilding onReloaded={log.more} />}
      <Annotations
        capabilities={capabilities}
        build={build}
        codeMode={true}
        errors={errors}
        warnings={warnings}
        lines={linesOfErrors(steps, errors)}
        onLine={(line) => {
          const step = steps.find(({ lines }) => lines.some(({ number }) => number === line));
          if (step != null) choose(step.name, true);
          setTarget({ line, turn: (target?.turn ?? 0) + 1 });
        }}
      />
      {/* A refused build ran no step. */}
      {build.state !== "refused" && steps.length > 0 && (
        <BuildSteps build={build} steps={steps} chosen={chosen} onChoose={choose} target={target} />
      )}
    </>
  );
}
