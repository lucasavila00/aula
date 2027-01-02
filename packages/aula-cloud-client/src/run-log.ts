// The log of a run in the browser: the lines that the page has, and the request for the next ones. The server
// (`run_log.rs`) gives only the lines after those that the page has.
import type { Capabilities } from "@beff/diy";

import type { FetchCapability } from "./capabilities.ts";
import { type RunLog, runLogParser, type LogLine } from "./generated/contract.ts";
import type { Finding } from "aula-contract";
import { jsonAt } from "./json-answer.ts";
import { withQuery } from "./use-list-search.ts";

/** What the page knows of the log now. */
export interface ShownLog extends Pick<RunLog, "lines" | "until"> {
  /** The last request failed: the page does not have the newest lines. */
  readonly behind: boolean;
}

/** The log of one run, for `useSyncExternalStore`. */
export interface LogStore {
  /** Asks for the first lines too. */
  readonly subscribe: (changed: () => void) => () => void;
  readonly shown: () => ShownLog;
  /** Asks for the lines that came after those of the page. */
  readonly more: () => void;
}

/** The log at the link `url`. A request that fails changes no line: the next one asks for the same lines. */
export function logStore(capabilities: Capabilities<FetchCapability>, url: string): LogStore {
  const changes = new Set<() => void>();
  let shown: ShownLog = { lines: [], until: 0, behind: false };
  let next: RunLog["next"] = 0;
  let turn = Promise.resolve();
  const show = (log: ShownLog): void => {
    shown = log;
    for (const changed of changes) changed();
  };
  const load = async (): Promise<void> => {
    const got = await jsonAt(capabilities, withQuery(url, { after: String(next) }));
    if (got._tag === "Left") {
      if (got.left === "failed") show({ ...shown, behind: true });
      return;
    }
    const log = runLogParser.parse(got.right);
    next = log.next;
    show({
      lines: log.lines.length === 0 ? shown.lines : [...shown.lines, ...log.lines],
      until: log.until,
      behind: false,
    });
  };
  const more = (): void => {
    // One request at a time: two would get the same lines.
    turn = turn.then(load);
  };
  return {
    subscribe: (changed) => {
      changes.add(changed);
      more();
      return () => {
        changes.delete(changed);
      };
    },
    shown: () => shown,
    more,
  };
}

/** A line of a step. */
export interface NumberedLine extends LogLine {
  /** Its number in the log of the run. */
  readonly number: number;
  /** Its time in milliseconds from the start of the run. */
  readonly after: number;
}

/** A step of a run and its lines. */
export interface LogStep {
  readonly name: string;
  /** Its time in milliseconds. */
  readonly ms: number;
  readonly lines: readonly NumberedLine[];
}

/** The steps of `log`, in order. A step ends when the next one starts. */
export function stepsOf({ lines, until }: ShownLog): LogStep[] {
  const steps: { name: string; from: number; lines: NumberedLine[] }[] = [];
  let number = 0;
  for (const line of lines) {
    if (line.text == null) steps.push({ name: line.step, from: line.at, lines: [] });
    else steps.at(-1)?.lines.push({ ...line, number: ++number, after: line.at - (steps[0]?.from ?? line.at) });
  }
  return steps.map(({ name, from, lines: own }, at) => ({
    name,
    ms: Math.max(0, (steps[at + 1]?.from ?? until) - from),
    lines: own,
  }));
}

/** For each error, the number of the line of the log that says it, or null. The errors and their lines have the same
 * order, and a line of a report starts with its place in the file: `15:9 error[wait-bad-duration]: …`. */
export function linesOfErrors(
  steps: readonly LogStep[],
  errors: readonly Finding[],
): readonly (number | null | undefined)[] {
  const left = steps.flatMap(({ lines }) => lines).filter(({ level }) => level === "error");
  return errors.map(({ message, line }) => {
    const [first = ""] = message.split("\n");
    const at = left.findIndex(
      ({ text }) => text?.includes(first) === true && (line == null || text.trimStart().startsWith(`${String(line)}:`)),
    );
    return at === -1 ? null : left.splice(at, 1)[0]?.number;
  });
}
