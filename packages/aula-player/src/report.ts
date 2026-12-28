// The player's facts in the bug report of the error screen (#991): what made the page (the
// versions and the commit), the page (its URL and the voice) and the browser. The report is the
// one of aula-ui, as in the aula-cloud web app. The app (app.ts) gives it the values of the page
// and of the browser.

import type { Crash } from "aula-ui/crash";
import { bugReport } from "aula-ui/report";

import type { BuildFacts } from "./build-facts.ts";

/** What the report says. */
export interface PlayerReportFacts {
  /** What made the page, as Info shows it. */
  build: BuildFacts;
  /** The URL of the page: the project and the chapter. */
  url: string;
  /** The voice that plays. */
  voice: string;
  /** `navigator.userAgent`. */
  browser: string;
  /** The error that stopped the app. */
  crash: Crash;
  /** The errors after the first one, in order. */
  later: readonly Crash[];
}

/** The bug report of `facts`, in Markdown. */
export function playerBugReport(facts: PlayerReportFacts): string {
  return bugReport({
    facts: [
      ["aula", facts.build.aula],
      ["aula-voice", facts.build.voice],
      ["commit", facts.build.commit],
      ["page", facts.url],
      ["voice", facts.voice],
      ["browser", facts.browser],
    ],
    crash: facts.crash,
    later: facts.later,
  });
}
