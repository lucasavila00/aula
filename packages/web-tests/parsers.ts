// The validators of the data that crosses a boundary (Beff, generated from these types into
// generated/ by `pnpm prepare`): the parts of a Chromium trace that main-thread.ts reads.

import parse from "./generated/parser.js";

/** A Chromium trace (`browser.stopTracing`). */
export interface Trace {
  traceEvents: unknown[];
}

/** An event of a trace. Times are in microseconds. */
export interface TraceEvent {
  name: string;
  /** The phase: "X" is a complete event (with `dur`), "M" is metadata. */
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  /** The wall time of a complete event. */
  dur?: number | null | undefined;
  /** The CPU time of a complete event: the time that its thread ran. */
  tdur?: number | null | undefined;
}

/** The event TracingStartedInBrowser: the frames of the traced page. */
export interface TracingStarted {
  args: { data: { frames: { processId: number; isOutermostMainFrame?: boolean | null | undefined }[] } };
}

/** A metadata event thread_name: the name of a thread. */
export interface ThreadName {
  args: { name: string };
}

/** The parts of an event's arguments that tell where its work comes from. */
export interface StepArgs {
  args: {
    /** The source of a task (ThreadControllerImpl::RunTask). */
    src_file?: string | null | undefined;
    src_func?: string | null | undefined;
    data?:
      | {
          /** The script of a function call. */
          url?: string | null | undefined;
          functionName?: string | null | undefined;
          lineNumber?: number | null | undefined;
          columnNumber?: number | null | undefined;
          /** The type of an event (EventDispatch). */
          type?: string | null | undefined;
        }
      | null
      | undefined;
  };
}

export const Parsers = parse.buildParsers<{
  Trace: Trace;
  TraceEvent: TraceEvent;
  TracingStarted: TracingStarted;
  ThreadName: ThreadName;
  StepArgs: StepArgs;
}>();
