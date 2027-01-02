// The steps of a run with their log, in the form of GitHub Actions: each step has its state, its name
// and its time, and opens to its numbered lines. The step that runs is open and the window follows its new lines. The
// step that failed is open at its error.
import { Button, Collapsible, LinkButton, Loader } from "@cloudflare/kumo";
import { ArrowDownIcon, ArrowSquareOutIcon, CaretRightIcon } from "@phosphor-icons/react";
import { counted, durationText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";
import { useState, useSyncExternalStore } from "react";

import type { LogStep, NumberedLine } from "./run-log.ts";
import { type EndFollower, endFollower } from "./follow-end.ts";
import type { RunDetail } from "./generated/contract.ts";
import { StateIcon } from "./git-parts.tsx";
import { RowsPart } from "./part.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** How many lines of a step the page shows at first, and how many each click adds. */
const LINES = 1000;

type StepState = "passed" | "running" | "failed" | "stopped";

/** The state of the last step that started, by the state of its run. Each step before it passed. */
const LAST: Readonly<Record<RunDetail["state"], StepState>> = {
  queued: "running",
  running: "running",
  passed: "passed",
  failed: "failed",
  stopped: "stopped",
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
  strings,
  lines,
  running,
  target,
}: {
  readonly strings: CloudStrings;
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
            {counted(strings.runs.earlier, Math.min(earlier, LINES), strings)}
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
                title={fill(strings.runs.after, { time: durationText(line.after, strings) })}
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
        // The state of the run is the only status for a screen reader.
        <div aria-hidden="true" className="py-1 pl-[52px] upto640:pl-[40px]">
          <Loader size={12} className="text-kumo-subtle" />
        </div>
      )}
    </div>
  );
}

function Step({
  strings,
  step,
  state,
  end,
  chosen,
  onChoose,
  target,
}: {
  readonly strings: CloudStrings;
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
          <StateIcon state={state} size={16} />
          <span className="min-w-0 flex-1 font-mono text-[13px] wrap-anywhere text-kumo-strong">
            {step.name} <span className="sr-only">{strings.runs.stepStates[state]}</span>
          </span>
          <span className="flex-none text-kumo-subtle tabular-nums">{durationText(step.ms, strings)}</span>
        </Collapsible.Trigger>
        <Collapsible.Panel>
          <div {...(running ? { ref: end.text } : {})}>
            <Lines strings={strings} lines={step.lines} running={running} target={target} />
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

/** The card **Steps** of `run`. */
export function RunSteps({
  strings,
  run,
  steps,
  chosen,
  onChoose,
  target,
}: {
  readonly strings: CloudStrings;
  readonly run: RunDetail;
  readonly steps: readonly LogStep[];
  /** Whether each step is open that the person opened or closed, by its name. */
  readonly chosen: Readonly<Record<string, boolean>>;
  readonly onChoose: (step: string, open: boolean) => void;
  readonly target: LogTarget | null | undefined;
}) {
  const [end] = useState(endFollower);
  const lost = useSyncExternalStore(end.subscribe, end.lost);
  const stateAt = (at: number): StepState => (at < steps.length - 1 ? "passed" : LAST[run.state]);
  return (
    <RowsPart
      level={2}
      title={strings.runs.steps}
      action={
        <LinkButton
          variant="ghost"
          size="sm"
          href={run.rawLog}
          external
          icon={<ArrowSquareOutIcon size={14} aria-hidden="true" />}
        >
          {strings.runs.rawLog}
        </LinkButton>
      }
    >
      <ol className="m-0 list-none p-0">
        {steps.map((step, at) => (
          // A run has each step one time.
          <Step
            key={step.name}
            strings={strings}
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
            {strings.runs.follow}
          </Button>
        </div>
      )}
    </RowsPart>
  );
}
