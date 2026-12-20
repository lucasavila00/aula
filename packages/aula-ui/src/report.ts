// The bug report of the error screen (#991, #2266): plain Markdown that the person copies and
// sends. It gives the facts of the page that the host passes (which aula made it, the page's URL,
// the browser, and for the player its voice), the error with its causes and its stack, and each
// error after the first one.

import type { Crash } from "./crash.ts";

/** What the report says. */
export interface ReportFacts {
  /** The facts of the page, in order: each is one `- <name>: <value>` line. */
  facts: readonly (readonly [name: string, value: string])[];
  /** The error that stopped the app. */
  crash: Crash;
  /** The errors after the first one, in order. */
  later: readonly Crash[];
}

/** The text of `crash`: its message with its causes, its place and its stack. */
const errorText = (crash: Crash): string =>
  [crash.message, ...(crash.place == null ? [] : [`at ${crash.place}`]), ...crash.stack].join("\n");

/** The bug report of `report`, in Markdown. */
export function bugReport(report: ReportFacts): string {
  const lines = [
    "## aula bug report",
    "",
    ...report.facts.map(([name, value]) => `- ${name}: ${value}`),
    "",
    "### Error",
    "",
    "```text",
    errorText(report.crash),
    "```",
  ];
  if (report.later.length > 0)
    lines.push(
      "",
      "### Errors after the first one",
      "",
      ...report.later.map((crash) => `- ${crash.message.split("\n").join(" / ")}`),
    );
  return `${lines.join("\n")}\n`;
}
