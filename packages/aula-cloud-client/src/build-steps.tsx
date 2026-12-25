// The steps of a build with their log, in code mode, in the form of GitHub Actions: each step has its state, its name
// and its time, and opens to its numbered lines. The step that runs is open and the window follows its new lines. The
// step that failed is open at its error.
import type { Capabilities } from "@beff/diy";
import { Button, Collapsible, LayerCard, LinkButton, Loader } from "@cloudflare/kumo";
import {
  ArrowDownIcon,
  CaretRightIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  MinusCircleIcon,
  StopCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { useState, useSyncExternalStore } from "react";

import { type LogStep, logStore, type NumberedLine, stepsOf } from "./build-log.ts";
import type { HttpCapability } from "./capabilities.ts";
import { type EndFollower, endFollower } from "./follow-end.ts";
import type { BuildDetail } from "./generated/contract.ts";
import { duration } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";

/** How many lines of a step the page shows at first, and how many each click adds. */
const LINES = 1000;

type StepState = "passed" | "running" | "failed" | "stopped" | "waiting" | "skipped";

/** The state of the last step that started, by the state of its build. Each step before it passed. */
const LAST: Readonly<Record<BuildDetail["state"], StepState>> = {
  accepted: "running",
  queued: "running",
  running: "running",
  passed: "passed",
  failed: "failed",
  stopped: "stopped",
  refused: "stopped",
};

const MARK: Readonly<Record<StepState, React.ReactNode>> = {
  passed: <CheckCircleIcon size={16} weight="fill" className="flex-none text-kumo-success" />,
  running: <Loader size={16} className="flex-none text-kumo-warning" />,
  failed: <XCircleIcon size={16} weight="fill" className="flex-none text-kumo-danger" />,
  stopped: <StopCircleIcon size={16} weight="fill" className="flex-none text-kumo-subtle" />,
  waiting: <CircleDashedIcon size={16} className="flex-none text-kumo-subtle" />,
  skipped: <MinusCircleIcon size={16} className="flex-none text-kumo-subtle" />,
};

/** The look of a line: a problem, the command of the step, or an output. */
const toneOf = ({ level, text }: NumberedLine): string => {
  if (level === "error") return "bg-kumo-danger-tint text-kumo-danger";
  if (level === "warning") return "bg-kumo-warning-tint";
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
              className="w-[52px] flex-none pr-3 text-right text-kumo-subtle select-none upto640:w-[40px] upto640:pr-2"
            >
              {line.number}
            </span>
            <span className="min-w-0 flex-1 pr-4 wrap-anywhere whitespace-pre-wrap">{line.text}</span>
          </li>
        ))}
      </ol>
      {running && (
        <div className="py-1 pl-[52px] upto640:pl-[40px]">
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
          <CaretRightIcon
            size={12}
            className={`flex-none text-kumo-subtle transition-transform ${open ? "rotate-90" : ""} ${empty ? "invisible" : ""}`}
          />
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
  readonly capabilities: Capabilities<HttpCapability>;
  readonly build: BuildDetail;
  readonly active: boolean;
}) {
  const [log] = useState(() => logStore(capabilities, build.log));
  const [end] = useState(endFollower);
  const lost = useSyncExternalStore(end.subscribe, end.lost);
  const shown = useSyncExternalStore(log.subscribe, log.shown);
  const steps = stepsOf(shown);
  const last = steps.findLastIndex(({ ms }) => ms != null);
  const stateAt = (at: number): StepState => {
    if (at < last) return "passed";
    if (at === last) return LAST[build.state];
    return active ? "waiting" : "skipped";
  };
  return (
    <>
      {/* After the end of the build too, when the page does not have its last lines. */}
      {(active || shown.behind) && <ReloadWhileBuilding onReloaded={log.more} />}
      {steps.length > 0 && (
        <section aria-label="Steps">
          {/* `overflow-clip`: with `overflow-hidden`, a row does not stay at the top of the window. */}
          <LayerCard className="overflow-clip">
            <LayerCard.Secondary className="flex items-center gap-2">
              <h2 className="m-0 flex-1 text-[14px] leading-5 font-medium text-kumo-strong">Steps</h2>
              <LinkButton variant="ghost" size="sm" className="-my-1.5 -mr-2" href={build.rawLog} target="_blank">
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
                    icon={<ArrowDownIcon size={14} />}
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
