// `getCallSites` of `node:util` for the browser. The engine (@beff/lonim) records the place of
// each chapter row from the call stack; in the Pages build Vite resolves its `node:util` import
// here. The chapter code runs from esbuild bundles (bundle.ts), so every frame is mapped back
// through the bundle's source map to the original file (a path from the checkout root), line
// and column: the engine and the diagnostics then name the same places as the CLI does.

import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";

/** One frame of a call stack, as Node's `util.getCallSites` gives it. */
export interface CallSite {
  functionName: string;
  /** The original file (a path from the checkout root), or the script URL when unmapped. */
  scriptName: string;
  scriptId: string;
  /** From 1. */
  lineNumber: number;
  /** From 1. */
  columnNumber: number;
}

/** The source map of each loaded bundle, by its URL, with the prefix to drop from its
 * source names. */
const maps = new Map<string, { map: TraceMap; prefix: string }>();

/** Maps the frames of the bundle at `url` through `map` (a source map's JSON); esbuild names
 * each source `<prefix><path>`. */
export function registerSourceMap(url: string, map: string, prefix: string): void {
  maps.set(url, { map: new TraceMap(map), prefix });
}

/** Forgets the bundle at `url`. */
export function forgetSourceMap(url: string): void {
  maps.delete(url);
}

/** The original place of `line:column` (both from 1) in the script at `url`. */
export function original(url: string, line: number, column: number): { file: string; line: number; column: number } {
  const entry = maps.get(url);
  if (!entry) return { file: url, line, column };
  const found = originalPositionFor(entry.map, { line, column: column - 1 });
  if (found.source === null || found.line === null || found.column === null) return { file: url, line, column };
  const file = found.source.startsWith(entry.prefix) ? found.source.slice(entry.prefix.length) : found.source;
  return { file, line: found.line, column: found.column + 1 };
}

/** One line of a V8 (`at f (url:1:2)`) or SpiderMonkey/JavaScriptCore (`f@url:1:2`) stack. */
function parseFrame(raw: string): { functionName: string; url: string; line: number; column: number } | null {
  const text = raw.trim();
  let functionName = "";
  let at: string;
  if (text.startsWith("at ")) {
    const body = text.slice(3);
    const paren = /^(.*) \((.*)\)$/.exec(body);
    functionName = paren?.[1] ?? "";
    at = paren?.[2] ?? body;
  } else {
    const sign = text.lastIndexOf("@", text.search(/:\d+:\d+$/));
    if (sign < 0) return null;
    functionName = text.slice(0, sign);
    at = text.slice(sign + 1);
  }
  const place = /^(.*):(\d+):(\d+)$/.exec(at);
  if (place?.[1] === undefined || place[2] === undefined || place[3] === undefined) return null;
  return {
    functionName: functionName.replace(/^(async |new )/, ""),
    url: place[1],
    line: Number(place[2]),
    column: Number(place[3]),
  };
}

/** The frames of a stack text, mapped to their original places. */
export function callSitesOf(stack: string): CallSite[] {
  const out: CallSite[] = [];
  for (const line of stack.split("\n")) {
    const frame = parseFrame(line);
    if (!frame) continue;
    const place = original(frame.url, frame.line, frame.column);
    out.push({
      functionName: frame.functionName,
      scriptName: place.file,
      scriptId: "",
      lineNumber: place.line,
      columnNumber: place.column,
    });
  }
  return out;
}

/** The stack text of `stack` with every frame at its original place, in V8's form: what the
 * CLI's diagnostics read. */
export function mapStack(stack: string): string {
  return stack
    .split("\n")
    .map((line) => {
      const frame = parseFrame(line);
      if (!frame) return line;
      const place = original(frame.url, frame.line, frame.column);
      const where = `${place.file}:${String(place.line)}:${String(place.column)}`;
      return frame.functionName ? `    at ${frame.functionName} (${where})` : `    at ${where}`;
    })
    .join("\n");
}

/** The call stack of the caller of the function that calls this, like `util.getCallSites()`. */
export function getCallSites(): CallSite[] {
  // Drop this function's own frame.
  return callSitesOf(new Error().stack ?? "").slice(1);
}
