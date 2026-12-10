// The stack frames of an error in a page, where the user's code runs from bundles: each stack line
// of V8, SpiderMonkey or JavaScriptCore (`parseFrame` of @beff/aula-core/run), mapped to its
// original place by the caller.

import { parseFrame, type StackFrame } from "@beff/aula-core/run";

/** Where a place of a script is in the original files: `original(url, line, column)`. */
type Original = (url: string, line: number, column: number) => { file: string; line: number; column: number };

/** The frames of an error, from its stack of V8 (`at f (url:1:2)`), SpiderMonkey or
 * JavaScriptCore (`f@url:1:2`), each at the original place that `original` gives (a bundle's
 * source map). */
export const bundleFrames =
  (original: Original) =>
  (error: Error): StackFrame[] => {
    const out: StackFrame[] = [];
    for (const line of (error.stack ?? "").split("\n")) {
      const frame = parseFrame(line);
      if (!frame) continue;
      const place = original(frame.file, frame.line, frame.col);
      out.push({ function: frame.function, file: place.file, line: place.line, col: place.column });
    }
    return out;
  };
