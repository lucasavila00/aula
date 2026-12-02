// The tasks of a page's main thread, read from a Chromium trace (`browser.startTracing` with
// `TRACE_CATEGORIES`, then `browser.stopTracing`).
//
// Each task has two lengths: its wall time and its CPU time (the time that the thread ran). On a
// shared CI runner, the system can stop the thread in a task to run other threads and processes:
// the task's wall time then grows, but its CPU time does not. The CPU time is the page's own work.

import { Parsers, type TraceEvent } from "./parsers.ts";

/** The trace categories that `mainThreadTasks` reads. */
export const TRACE_CATEGORIES = [
  // RunTask: each task of each thread, with its wall time (dur) and CPU time (tdur).
  "disabled-by-default-devtools.timeline",
  // What a task does: timers, frames, events, style, layout, paint, scripts.
  "devtools.timeline",
  // The source of each task (ThreadControllerImpl::RunTask).
  "toplevel",
];

/** A task of the main thread. Times are in milliseconds. */
interface Task {
  /** The start of the task, on the trace's clock. */
  start: number;
  /** The wall time of the task. */
  wall: number;
  /** The CPU time of the task: the time that the thread ran. */
  cpu: number;
  /** The longest steps in the task, one on each line, indented by their depth. */
  steps: string[];
}

/** A complete event ("X"): it has a wall time. With its raw event, for its arguments. */
type Span = TraceEvent & { dur: number; raw: unknown };

/** Steps shorter than this, in milliseconds, are not in `Task.steps`. */
const STEP_MS = 5;

/** The most steps of a task in `Task.steps`. */
const STEPS = 20;

const ms = (us: number): string => (us / 1000).toFixed(1);

/** The line of a step: its name, its source or script, its wall time and its CPU time. */
function stepLine(e: Span, depth: number): string {
  const parsed = Parsers.StepArgs.safeParse(e.raw);
  const args = parsed.success ? parsed.data.args : {};
  const where: string[] = [];
  if (args.src_func !== undefined) where.push(`${args.src_file ?? ""} ${args.src_func}`);
  const data = args.data ?? {};
  if (data.url !== undefined && data.url !== "")
    where.push(
      `${data.functionName === undefined || data.functionName === "" ? "(anonymous)" : data.functionName} ${data.url}:${String(data.lineNumber)}:${String(data.columnNumber)}`,
    );
  if (data.type !== undefined) where.push(data.type);
  const source = where.length > 0 ? ` (${where.join(", ")})` : "";
  const cpu = e.tdur === undefined ? "" : `, ${ms(e.tdur)} ms CPU`;
  return `${"  ".repeat(depth)}${e.name}${source}: ${ms(e.dur)} ms${cpu}`;
}

/**
 * The tasks of the main thread of the page's main frame that take more than `limit` milliseconds
 * of wall time or of CPU time, the count of all its tasks, and the longest wall time and CPU time of a task.
 */
export function mainThreadTasks(
  trace: Buffer,
  limit: number,
): {
  tasks: Task[];
  count: number;
  maxWall: number;
  maxCpu: number;
} {
  const raws = Parsers.Trace.parse(JSON.parse(trace.toString("utf8"))).traceEvents;
  const events: { event: TraceEvent; raw: unknown }[] = [];
  for (const raw of raws) {
    const parsed = Parsers.TraceEvent.safeParse(raw);
    if (parsed.success) events.push({ event: parsed.data, raw });
  }
  // The process of the page's main frame, and its main thread.
  const started = events.find(({ event }) => event.name === "TracingStartedInBrowser");
  const pid = Parsers.TracingStarted.parse(started?.raw).args.data.frames.find(
    (frame) => frame.isOutermostMainFrame === true,
  )?.processId;
  const main = events.find(
    ({ event, raw }) =>
      event.ph === "M" &&
      event.name === "thread_name" &&
      event.pid === pid &&
      Parsers.ThreadName.parse(raw).args.name === "CrRendererMain",
  )?.event;
  if (main === undefined) throw new Error("The trace has no main thread of the page");
  const spans: Span[] = [];
  for (const { event, raw } of events)
    if (event.ph === "X" && event.pid === main.pid && event.tid === main.tid && event.dur !== undefined)
      spans.push({ ...event, dur: event.dur, raw });
  spans.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  // The top-level tasks: a RunTask in a RunTask (a nested run loop) is part of the outer one.
  const runs: Span[] = [];
  for (const e of spans) {
    const last = runs.at(-1);
    if (e.name === "RunTask" && (last === undefined || e.ts >= last.ts + last.dur)) runs.push(e);
  }
  if (runs.length === 0) throw new Error("The trace has no task of the page's main thread");
  // Chromium gives no CPU time for some very short tasks (a few microseconds). Such a task counts
  // its wall time as its CPU time.
  if (!runs.some((e) => e.tdur !== undefined)) throw new Error("The trace has no CPU time of the tasks");
  const tasks: Task[] = [];
  for (const run of runs) {
    const cpu = (run.tdur ?? run.dur) / 1000;
    const wall = run.dur / 1000;
    if (wall <= limit && cpu <= limit) continue;
    // The steps of the task, as a tree: each step is in the last open step that holds it.
    const ends: number[] = [];
    const steps: string[] = [];
    for (const e of spans) {
      if (e === run || e.ts < run.ts || e.ts + e.dur > run.ts + run.dur) continue;
      while (ends.length > 0 && e.ts >= (ends.at(-1) ?? 0)) ends.pop();
      if (e.dur >= STEP_MS * 1000 && steps.length < STEPS) steps.push(stepLine(e, ends.length));
      ends.push(e.ts + e.dur);
    }
    tasks.push({ start: run.ts / 1000, wall, cpu, steps });
  }
  return {
    tasks,
    count: runs.length,
    maxWall: Math.max(...runs.map((run) => run.dur)) / 1000,
    maxCpu: Math.max(...runs.map((run) => run.tdur ?? run.dur)) / 1000,
  };
}
