// Diagnostics, the one format of every problem the tools report, and `Problems`: the error that
// carries them out of a command that could not run.
import path from "node:path";
import { EngineError } from "@beff/lonim/errors";
/** An error diagnostic with `code`. */
export function error(code, message, more = {}) {
    return { severity: "error", code, message, ...more, stack: [], related: [] };
}
/** A warning diagnostic with `code`. */
export function warning(code, message, more = {}) {
    return { severity: "warning", code, message, ...more, stack: [], related: [] };
}
/** True for an error. */
export const isError = (d) => d.severity === "error";
/** The error of a command that could not run: its diagnostics. */
export class Problems extends Error {
    diagnostics;
    constructor(diagnostics) {
        super(diagnostics.map((d) => d.message).join("\n"));
        this.diagnostics = diagnostics;
    }
}
/** The diagnostics of anything thrown: Problems as they are, any other error as `E-TOOL`. */
export function diagnosticsOf(e) {
    if (e instanceof Problems)
        return e.diagnostics;
    if (e instanceof EngineError)
        return [e.diagnostic];
    return [error("E-TOOL", e instanceof Error ? e.message : String(e))];
}
/** `d` with its source line from the file under `root` (the project root), when it has a
 * location, no source yet, and the file has that line. */
export async function withSource(capabilities, root, d) {
    if (d.source !== undefined || d.location === undefined)
        return d;
    let text;
    try {
        text = await capabilities.fs.readFile(path.resolve(root, d.location.file), "utf8");
    }
    catch {
        return d;
    }
    const lines = text.split("\n");
    if (lines.at(-1) === "")
        lines.pop();
    const line = lines[d.location.line - 1];
    return line === undefined || d.location.line < 1 ? d : { ...d, source: line.replace(/\r$/, "") };
}
/** `withSource` on each diagnostic. */
export function withSources(capabilities, root, diagnostics) {
    return Promise.all(diagnostics.map((d) => withSource(capabilities, root, d)));
}
const locationJson = (p) => ({ file: p.file, line: p.line, column: p.col });
/** The `--json` form of a diagnostic: the same fields. */
export function diagnosticJson(d) {
    return {
        severity: d.severity,
        code: d.code,
        message: d.message,
        location: d.location ? locationJson(d.location) : null,
        source: d.source ?? null,
        stack: d.stack.map((f) => ({ function: f.function, location: locationJson(f.location) })),
        hint: d.hint ?? null,
        related: d.related.map((r) => ({ label: r.label, location: locationJson(r.location) })),
    };
}
