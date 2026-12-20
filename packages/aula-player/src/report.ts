// The player's facts in the bug report of the error screen (#991): which aula made the page (the
// build tag and the commit), the page (its URL and the voice) and the browser. The report is the
// one of aula-ui, as in the aula-cloud web app. The app (app.ts) gives it the values of the page
// and of the browser.

import type { Crash } from "aula-ui/crash";
import { bugReport as report } from "aula-ui/report";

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

/** The bug report of `facts`, in Markdown. */
export function bugReport(facts: ReportFacts): string {
  return report({
    facts: [
      [
        "aula",
        `${facts.tag === "" ? "no build tag" : facts.tag}, commit ${facts.commit === "" ? "none (an npm or a local build)" : facts.commit}`,
      ],
      ["page", facts.url],
      ["voice", facts.voice],
      ["browser", facts.browser],
    ],
    crash: facts.crash,
    later: facts.later,
  });
}
