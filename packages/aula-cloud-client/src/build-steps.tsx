// The steps of a build with their log, in code mode, in the form of GitHub Actions: each step has its state, its name
// and its time, and opens to its numbered lines. The step that runs is open and the window follows its new lines. The
// step that failed is open at its error.
import { Button, Collapsible, LinkButton, Loader } from "@cloudflare/kumo";
import { ArrowDownIcon, CaretRightIcon, CircleDashedIcon, MinusCircleIcon } from "@phosphor-icons/react";
import { useState, useSyncExternalStore } from "react";

import type { LogStep, NumberedLine } from "./build-log.ts";
import { type EndFollower, endFollower } from "./follow-end.ts";
import type { BuildDetail } from "./generated/contract.ts";
import { StateIcon } from "./git-parts.tsx";
import { duration, isActive } from "./page-texts.ts";
import { RowsPart } from "./part.tsx";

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

/** The icon of a step. The states of a build have the icon of the build. */
const MARK: Readonly<Record<StepState, React.ReactNode>> = {
  passed: <StateIcon state="passed" size={16} />,
  running: <StateIcon state="running" size={16} />,
  failed: <StateIcon state="failed" size={16} />,
  stopped: <StateIcon state="stopped" size={16} />,
  waiting: <CircleDashedIcon size={16} className="flex-none text-kumo-subtle" />,
  skipped: <MinusCircleIcon size={16} className="flex-none text-kumo-subtle" />,
};

/** The look of a line: a problem, the command of the step, or an output. */
const toneOf = ({ level, text }: NumberedLine): string => {
  if (level === "error") return "bg-kumo-danger-tint text-kumo-danger";
  if (level === "warning") return "bg-kumo-warning-tint";
  return text?.startsWith("$ ") === true ? "font-semibold text-kumo-strong" : "";
};

/** The line of the log that the person asked for. */
export interface LogTarget {
  readonly line: number;
  /** How many times the person asked for a line: a second click goes to the same line again. */
  readonly turn: number;
}

const goTo = (line: HTMLElement | null | undefined): void => line?.scrollIntoView({ block: "center" });

/** The lines of a step. Each one is a text of React: nothing in it is HTML. */
function Lines({
  lines,
  running,
  target,
}: {
  readonly lines: readonly NumberedLine[];
  readonly running: boolean;
  readonly target: LogTarget | null | undefined;
}) {
  const [most, setMost] = useState(LINES);
  const targetAt = lines.findIndex(({ number }) => number === target?.line);
  const last = Math.max(0, lines.length - most);
  const earlier = targetAt === -1 ? last : Math.min(last, targetAt);
  return (
    <div className="border-t border-kumo-hairline bg-kumo-elevated py-1.5 font-mono text-[12px] leading-5">
      {earlier > 0 && (
        <div className="px-3 pb-1">
          <Button variant="ghost" size="sm" onClick={() => setMost(lines.length - earlier + LINES)}>
            Show {Math.min(earlier, LINES).toLocaleString("en")} earlier lines
          </Button>
        </div>
      )}
      <ol className="m-0 list-none p-0">
        {lines.slice(earlier).map((line) => {
          const isTarget = line.number === target?.line;
          return (
            <li
              key={isTarget ? `${String(line.number)}/${String(target?.turn)}` : line.number}
              {...(isTarget ? { ref: goTo } : {})}
              className={`flex ${isTarget ? "bg-kumo-info-tint shadow-[inset_2px_0_0_var(--color-kumo-brand)]" : toneOf(line)}`}
            >
              <span
                title={`${duration(line.after)} after the start of the build`}
                className="w-[52px] flex-none pr-3 text-right text-kumo-subtle select-none upto640:w-[40px] upto640:pr-2"
              >
                {line.number}
              </span>
              <span className="min-w-0 flex-1 pr-4 wrap-anywhere whitespace-pre-wrap">{line.text}</span>
            </li>
          );
        })}
      </ol>
      {running && (
        // The state of the build is the only status for a screen reader.
        <div aria-hidden="true" className="py-1 pl-[52px] upto640:pl-[40px]">
          <Loader size={12} className="text-kumo-subtle" />
        </div>
      )}
    </div>
  );
}

function Step({
  step,
  state,
  end,
  chosen,
  onChoose,
  target,
}: {
  readonly step: LogStep;
  readonly state: StepState;
  readonly end: EndFollower;
  /** What the person chose. Null: the page decides. */
  readonly chosen: boolean | null | undefined;
  readonly onChoose: (open: boolean) => void;
  readonly target: LogTarget | null | undefined;
}) {
  const running = state === "running";
  const empty = step.lines.length === 0;
  const open = !empty && (chosen ?? (running || state === "failed" || state === "stopped"));
  return (
    <li className="border-t border-kumo-hairline first:border-t-0">
      <Collapsible.Root open={open} onOpenChange={(next) => onChoose(next)}>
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
            {step.name} <span className="sr-only">{state}</span>
          </span>
          {step.ms != null && <span className="flex-none text-kumo-subtle tabular-nums">{duration(step.ms)}</span>}
        </Collapsible.Trigger>
        <Collapsible.Panel>
          <div {...(running ? { ref: end.text } : {})}>
            <Lines lines={step.lines} running={running} target={target} />
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

/** The card **Steps** of `build`. */
export function BuildSteps({
  build,
  steps,
  chosen,
  onChoose,
  target,
}: {
  readonly build: BuildDetail;
  readonly steps: readonly LogStep[];
  /** Whether each step is open that the person opened or closed, by its name. */
  readonly chosen: Readonly<Record<string, boolean>>;
  readonly onChoose: (step: string, open: boolean) => void;
  readonly target: LogTarget | null | undefined;
}) {
  const [end] = useState(endFollower);
  const lost = useSyncExternalStore(end.subscribe, end.lost);
  const last = steps.findLastIndex(({ ms }) => ms != null);
  const stateAt = (at: number): StepState => {
    if (at < last) return "passed";
    if (at === last) return LAST[build.state];
    return isActive(build) ? "waiting" : "skipped";
  };
  return (
    <RowsPart
      title="Steps"
      action={
        <LinkButton variant="ghost" size="sm" href={build.rawLog} target="_blank">
          Raw log
        </LinkButton>
      }
    >
      <ol className="m-0 list-none p-0">
        {steps.map((step, at) => (
          // A build has each step one time.
          <Step
            key={step.name}
            step={step}
            state={stateAt(at)}
            end={end}
            chosen={chosen[step.name]}
            onChoose={(open) => onChoose(step.name, open)}
            target={target}
          />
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
    </RowsPart>
  );
}
