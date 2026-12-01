// The stack frames of an error in the browser (`Host.frames` of the app). The chapter code runs
// from esbuild bundles, so every frame is mapped back through the bundle's source map to the
// original file (a path from the workspace root), line and column: the engine and the diagnostics
// then name the same places as the CLI does. @beff/aula-project reads the stack lines; this file
// keeps the source map of each loaded bundle.

import { bundleFrames } from "@beff/aula-project";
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

/** The frames of an error in the browser, each at its original place. */
export const frames = bundleFrames(original);
