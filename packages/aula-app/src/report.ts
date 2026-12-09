// The bug report of the error screen (#991): plain Markdown that the viewer copies and sends. It
// says which aula made the page (the build tag and the commit), the page (its URL and the voice),
// the browser, the error with its causes and its stack, and each error after the first one. The
// app (app.ts) gives it the values of the page and of the browser.

import type { Crash } from "./crash.ts";

/** What the report says. */
export interface ReportFacts {
  /** The build tag of the page: the aula version and the aula-voice release. */
  tag: string;
  /** The git commit of the build, or "" for an npm or a local build. */
  commit: string;
  /** The URL of the page: the project and the chapter. */
  url: string;
  /** The voice that plays, and the player's setting of the voice. */
  voice: string;
  /** `navigator.userAgent`. */
  browser: string;
  /** The error that stopped the app. */
  crash: Crash;
  /** The errors after the first one, in order. */
  later: readonly Crash[];
}

/** The text of `crash`: its message with its causes, its place and its stack. */
const errorText = (crash: Crash): string =>
  [crash.message, ...(crash.place === null ? [] : [`at ${crash.place}`]), ...crash.stack].join("\n");

/** The bug report of `facts`, in Markdown. */
export function bugReport(facts: ReportFacts): string {
  const lines = [
    "## aula bug report",
    "",
    `- aula: ${facts.tag === "" ? "no build tag" : facts.tag}, commit ${facts.commit === "" ? "none (an npm or a local build)" : facts.commit}`,
    `- page: ${facts.url}`,
    `- voice: ${facts.voice}`,
    `- browser: ${facts.browser}`,
    "",
    "### Error",
    "",
    "```text",
    errorText(facts.crash),
    "```",
  ];
  if (facts.later.length > 0)
    lines.push(
      "",
      "### Errors after the first one",
      "",
      ...facts.later.map((crash) => `- ${crash.message.split("\n").join(" / ")}`),
    );
  return `${lines.join("\n")}\n`;
}
