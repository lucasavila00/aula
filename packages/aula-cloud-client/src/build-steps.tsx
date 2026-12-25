// The steps of a build with their log, in code mode, in the form of GitHub Actions: each step has its state, its name
// and its time, and opens to its numbered lines. The step that runs is open and the window follows its new lines. The
// step that failed is open at its error.
import type { Capabilities } from "@beff/diy";
import { Button, Collapsible, LayerCard, LinkButton, Loader } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { useState, useSyncExternalStore } from "react";

import { type LogStep, logStore, type NumberedLine, plainLog, stepsOf } from "./build-log.ts";
import type { CloudInertiaCapability, HttpCapability } from "./capabilities.ts";
import { type EndFollower, endFollower } from "./follow-end.ts";
import type { BuildDetail } from "./generated/contract.ts";
import { duration } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";
import { Chevron } from "./videos.tsx";

/** How many lines of a step the page shows at first, and how many each click adds. */
const LINES = 1000;

type StepState = "passed" | "running" | "failed" | "stopped" | "waiting" | "skipped";

/** The state of the last step that started. Each step before it passed. */
const lastState = ({ state }: BuildDetail): StepState => {
  switch (state) {
    case "accepted":
    case "queued":
    case "running":
      return "running";
    case "refused":
      return "stopped";
    case "failed":
    case "stopped":
    case "passed":
      return state;
  }
};

const MARK: Readonly<Record<StepState, React.ReactNode>> = {
  passed: <Icon name="check-circle-fill" className="text-kumo-success" />,
  running: <Loader size={16} className="text-kumo-warning" />,
  failed: <Icon name="x-circle-fill" className="text-kumo-danger" />,
  stopped: <Icon name="stop-circle-fill" className="text-kumo-subtle" />,
  waiting: <Icon name="circle-dashed" className="text-kumo-subtle" />,
  skipped: <Icon name="minus-circle" className="text-kumo-subtle" />,
};

/** The look of a line: an error, the command of the step, or an output. */
const toneOf = ({ error, text }: NumberedLine): string => {
  if (error) return "bg-kumo-danger-tint text-kumo-danger";
  return text?.startsWith("$ ") === true ? "font-semibold text-kumo-strong" : "";
};

/** The lines of a step. Each one is a text of React: nothing in it is HTML. */
function Lines({ lines, running }: { readonly lines: readonly NumberedLine[]; readonly running: boolean }) {
  const [most, setMost] = useState(LINES);
  const earlier = Math.max(0, lines.length - most);
  return (
    <div className="border-t border-kumo-hairline bg-kumo-elevated py-1.5 font-mono text-[12px] leading-5">
      {earlier > 0 && (
        <div className="px-3 pb-1">
          <Button variant="ghost" size="sm" onClick={() => setMost(most + LINES)}>
            Show {Math.min(earlier, LINES)} earlier lines
          </Button>
        </div>
      )}
      <ol className="m-0 list-none p-0">
        {lines.slice(earlier).map((line) => (
          <li key={line.number} className={`flex ${toneOf(line)}`}>
            <span
              title={`${duration(line.after)} after the start of the build`}
              className="w-13 flex-none pr-3 text-right text-kumo-subtle select-none upto640:w-10 upto640:pr-2"
            >
              {line.number}
            </span>
            <span className="min-w-0 flex-1 pr-4 wrap-anywhere whitespace-pre-wrap">{line.text}</span>
          </li>
        ))}
      </ol>
      {running && (
        <div className="py-1 pl-13 upto640:pl-10">
          <Loader size={12} className="text-kumo-subtle" />
        </div>
      )}
    </div>
  );
}

function Step({ step, state, end }: { readonly step: LogStep; readonly state: StepState; readonly end: EndFollower }) {
  /** What the person chose. Null: the page decides. */
  const [chosen, setChosen] = useState<boolean | null | undefined>(null);
  const running = state === "running";
  const empty = step.lines.length === 0;
  const open = !empty && (chosen ?? (running || state === "failed" || state === "stopped"));
  return (
    <li className="border-t border-kumo-hairline first:border-t-0">
      <Collapsible.Root open={open} onOpenChange={setChosen}>
        <Collapsible.Trigger
          disabled={empty}
          className={`sticky top-0 flex min-h-10 w-full items-center gap-2.5 bg-kumo-base px-4 text-left ${empty ? "" : "cursor-pointer hover:bg-kumo-tint"}`}
        >
          <span className={`flex text-kumo-subtle ${empty ? "invisible" : ""}`}>
            <Chevron open={open} />
          </span>
          {MARK[state]}
          <span
            className={`min-w-0 flex-1 font-mono text-[13px] wrap-anywhere ${step.ms == null ? "text-kumo-subtle" : "text-kumo-strong"}`}
          >
            {step.name}
            <span className="sr-only">, {state}</span>
          </span>
          {step.ms != null && <span className="flex-none text-kumo-subtle tabular-nums">{duration(step.ms)}</span>}
        </Collapsible.Trigger>
        <Collapsible.Panel>
          <div {...(running ? { ref: end.text } : {})}>
            <Lines lines={step.lines} running={running} />
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

/** The card **Steps** of `build`. A build with no log has none, as that of a published version. */
export function BuildSteps({
  capabilities,
  build,
  active,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | HttpCapability>;
  readonly build: BuildDetail;
  readonly active: boolean;
}) {
  const path = { address: build.address, commit: build.commit, n: build.n };
  const [log] = useState(() => logStore(capabilities, path));
  const [end] = useState(endFollower);
  const lost = useSyncExternalStore(end.subscribe, end.lost);
  const steps = stepsOf(useSyncExternalStore(log.subscribe, log.shown));
  const last = steps.findLastIndex(({ ms }) => ms != null);
  const stateAt = (at: number): StepState => {
    if (at < last) return "passed";
    if (at === last) return lastState(build);
    return active ? "waiting" : "skipped";
  };
  return (
    <>
      {active && <ReloadWhileBuilding onReloaded={log.more} />}
      {steps.length > 0 && (
        <section aria-label="Steps">
          {/* `overflow-clip`: with `overflow-hidden`, a row does not stay at the top of the window. */}
          <LayerCard className="overflow-clip">
            <LayerCard.Secondary className="flex items-center gap-2">
              <h2 className="m-0 flex-1 text-[14px] leading-5 font-medium text-kumo-strong">Steps</h2>
              <LinkButton
                variant="ghost"
                size="sm"
                className="-my-1.5 -mr-2"
                href={plainLog(capabilities, path)}
                target="_blank"
              >
                Raw log
              </LinkButton>
            </LayerCard.Secondary>
            <LayerCard.Primary className="overflow-clip p-0">
              <ol className="m-0 list-none p-0">
                {steps.map((step, at) => (
                  // A build has each step one time.
                  <Step key={step.name} step={step} state={stateAt(at)} end={end} />
                ))}
              </ol>
              {lost && (
                <div className="pointer-events-none sticky bottom-4 flex justify-center pb-3">
                  <Button
                    variant="primary"
                    size="sm"
                    className="pointer-events-auto shadow-lg"
                    icon={<Icon name="arrow-down" />}
                    onClick={end.follow}
                  >
                    Follow the log
                  </Button>
                </div>
              )}
            </LayerCard.Primary>
          </LayerCard>
        </section>
      )}
    </>
  );
}
