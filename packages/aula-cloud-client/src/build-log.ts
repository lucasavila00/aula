// The log of a build in the browser: the lines that the page has, and the request for the next ones. The server
// (`build_log.rs`) gives only the lines after those that the page has.
import type { Capabilities } from "@beff/diy";
import { parseJson, settled } from "aula-engine/errors";

import type { HttpCapability } from "./capabilities.ts";
import { type BuildLog, buildLogParser, type Finding, type LogLine } from "./generated/contract.ts";

/** What the page knows of the log now. */
export interface ShownLog extends Pick<BuildLog, "steps" | "lines" | "until"> {
  /** The last request failed: the page does not have the newest lines. */
  readonly behind: boolean;
}

/** The log of one build, for `useSyncExternalStore`. */
export interface LogStore {
  /** Asks for the first lines too. */
  readonly subscribe: (changed: () => void) => () => void;
  readonly shown: () => ShownLog;
  /** Asks for the lines that came after those of the page. */
  readonly more: () => void;
}

/** The answer of the server for the link `url`, with its text. */
async function answerOf(capabilities: Capabilities<HttpCapability>, url: string) {
  const answer = await capabilities.http(url, { redirect: "manual" });
  return { answer, text: await answer.text() };
}

/** The log at the link `url`. A request that fails changes no line: the next one asks for the same lines. */
export function logStore(capabilities: Capabilities<HttpCapability>, url: string): LogStore {
  const changes = new Set<() => void>();
  let shown: ShownLog = { steps: [], lines: [], until: 0, behind: false };
  let next: BuildLog["next"] = 0;
  let turn = Promise.resolve();
  const show = (log: ShownLog): void => {
    shown = log;
    for (const changed of changes) changed();
  };
  const load = async (): Promise<void> => {
    const got = await settled(answerOf(capabilities, `${url}?after=${String(next)}`));
    // The network or the server failed.
    if (got._tag === "Left" || got.right.answer.status >= 500) {
      show({ ...shown, behind: true });
      return;
    }
    const { answer, text } = got.right;
    // The sign-in ended: the next visit of the page goes to the sign-in.
    if (answer.type === "opaqueredirect") return;
    if (!answer.ok) throw new Error(`the log of the build: ${String(answer.status)} ${text}`);
    const json = parseJson(text);
    if (json._tag === "Left") throw json.left;
    const log = buildLogParser.parse(json.right);
    next = log.next;
    show({
      steps: log.steps,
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
  /** Its number in the log of the build. */
  readonly number: number;
  /** Its time in milliseconds from the start of the build. */
  readonly after: number;
}

/** A step of a build and its lines. */
export interface LogStep {
  readonly name: string;
  /** Its time in milliseconds. Null: the step did not start. */
  readonly ms: number | null | undefined;
  readonly lines: readonly NumberedLine[];
}

/** The steps of `log`, in order, and then those that did not start. A step ends when the next one starts. */
export function stepsOf({ steps: names, lines, until }: ShownLog): LogStep[] {
  const steps: { name: string; from: number; lines: NumberedLine[] }[] = [];
  let number = 0;
  for (const line of lines) {
    if (line.text == null) steps.push({ name: line.step, from: line.at, lines: [] });
    else steps.at(-1)?.lines.push({ ...line, number: ++number, after: line.at - (steps[0]?.from ?? line.at) });
  }
  if (steps.length === 0) return [];
  const started = new Set(steps.map(({ name }) => name));
  return [
    ...steps.map(({ name, from, lines: own }, at) => ({
      name,
      ms: Math.max(0, (steps[at + 1]?.from ?? until) - from),
      lines: own,
    })),
    ...names.filter((name) => !started.has(name)).map((name) => ({ name, ms: null, lines: [] })),
  ];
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
