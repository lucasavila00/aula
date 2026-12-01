// The stack frames of an error in the browser (`Host.frames` of the app). The engine
// (@beff/aula) keeps an Error at each call that needs a place, and reads its frames when the
// chapter runs. The chapter code runs from esbuild bundles (@beff/aula-cli's bundle.ts), so
// every frame is mapped back through the bundle's source map to the original file (a path from
// the checkout root), line and column: the engine and the diagnostics then name the same places
// as the CLI does.

import type { StackFrame } from "@beff/aula/run";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";

/** The source map of each loaded bundle, by its URL, with the prefix to drop from its
 * source names. */
const maps = new Map<string, { map: TraceMap; prefix: string }>();

/** Maps the frames of the bundle at `url` through `map` (a source map's JSON); esbuild names
 * each source `<prefix><path>`. */
export function registerSourceMap(url: string, map: string, prefix: string): void {
  maps.set(url, { map: new TraceMap(map), prefix });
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

/** The frames of `error`, of V8 (`at f (url:1:2)`), SpiderMonkey or JavaScriptCore
 * (`f@url:1:2`), each at its original place. */
export function frames(error: Error): StackFrame[] {
  const out: StackFrame[] = [];
  for (const line of (error.stack ?? "").split("\n")) {
    const frame = parseFrame(line);
    if (!frame) continue;
    const place = original(frame.url, frame.line, frame.column);
    out.push({ function: frame.functionName, file: place.file, line: place.line, col: place.column });
  }
  return out;
}
