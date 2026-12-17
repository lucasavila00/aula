// The stack frames of an error where the user's code runs from bundles (the app, and the CLI's
// `aula web` and `aula site`): each stack line of V8, SpiderMonkey or JavaScriptCore (read by
// the engine: `stackFrames` of aula-engine), mapped to its original place through the source
// map of its bundle.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getEngineMemoized,
  once,
  type RunStorageCapability,
  stackFrames,
  type StackFrame,
} from "aula-engine";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";

/** Where a place of a script is in the original files. */
type Original = (url: string, line: number, column: number) => { file: string; line: number; column: number };

/** The source maps of the loaded bundles. `add` maps the frames of the bundle at `url` through
 * `map` (a source map's JSON); esbuild names each source `<prefix><path>`. `original` gives the
 * original place of `line:column` (both from 1) in the script at `url`. */
export interface SourceMaps {
  add(url: string, map: string, prefix: string): void;
  original: Original;
}

/** The source maps of the bundles of this run: none at its start. */
export function getSourceMapsMemoized(capabilities: Capabilities<RunStorageCapability>): SourceMaps {
  return once(capabilities, "sourceMaps", newSourceMaps);
}

/** New source maps, with no bundle. */
function newSourceMaps(): SourceMaps {
  const maps = new Map<string, { map: TraceMap; prefix: string }>();
  return {
    add: (url, map, prefix) => {
      maps.set(url, { map: new TraceMap(map), prefix });
    },
    original: (url, line, column) => {
      const entry = maps.get(url);
      if (!entry) return { file: url, line, column };
      const found = originalPositionFor(entry.map, { line, column: column - 1 });
      if (found.source == null || found.line == null || found.column == null) return { file: url, line, column };
      const file = found.source.startsWith(entry.prefix) ? found.source.slice(entry.prefix.length) : found.source;
      return { file, line: found.line, column: found.column + 1 };
    },
  };
}

/** The frames of an error, from its stack of V8 (`at f (url:1:2)`), SpiderMonkey or
 * JavaScriptCore (`f@url:1:2`), each at the original place that `placeOf` gives (a bundle's
 * source map: `SourceMaps.original`). */
export async function bundleFrames(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  placeOf: Original,
): Promise<(error: Error) => StackFrame[]> {
  const engine = await getEngineMemoized(capabilities);
  return (error) =>
    stackFrames(engine, error).map((frame) => {
      const place = placeOf(frame.file, frame.line, frame.col);
      return { function: frame.function, file: place.file, line: place.line, col: place.column };
    });
}

/** The frames of an error in a worker of the browser, each at its place in its script, as the
 * browser gives it: no frame is mapped through a source map. */
export function plainFrames(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<(error: Error) => StackFrame[]> {
  return bundleFrames(capabilities, (file, line, column) => ({ file, line, column }));
}
