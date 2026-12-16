// The stack frames of an error where the user's code runs from bundles (the app, and the CLI's
// `aula web` and `aula site`): each stack line of V8, SpiderMonkey or JavaScriptCore (read by
// the engine: `stackFrames` of aula-engine), mapped to its original place through the source
// map of its bundle.

import { type EngineClient, stackFrames, type StackFrame } from "aula-engine";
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
  if (found.source == null || found.line == null || found.column == null) return { file: url, line, column };
  const file = found.source.startsWith(entry.prefix) ? found.source.slice(entry.prefix.length) : found.source;
  return { file, line: found.line, column: found.column + 1 };
}

/** Where a place of a script is in the original files: `original(url, line, column)`. */
type Original = (url: string, line: number, column: number) => { file: string; line: number; column: number };

/** The frames of an error, from its stack of V8 (`at f (url:1:2)`), SpiderMonkey or
 * JavaScriptCore (`f@url:1:2`), each at the original place that `placeOf` gives (a bundle's
 * source map: `original`). */
export const bundleFrames =
  (engine: EngineClient, placeOf: Original) =>
  (error: Error): StackFrame[] =>
    stackFrames(engine, error).map((frame) => {
      const place = placeOf(frame.file, frame.line, frame.col);
      return { function: frame.function, file: place.file, line: place.line, col: place.column };
    });

/** The frames of an error in a worker of the browser, each at its place in its script, as the
 * browser gives it: no frame is mapped through a source map. */
export const plainFrames = (engine: EngineClient): ((error: Error) => StackFrame[]) =>
  bundleFrames(engine, (file, line, column) => ({ file, line, column }));
