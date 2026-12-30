// The player's facts in the bug report of the error screen (#991): those of Info (build-facts.ts), the URL of the page and
// the browser. The report is the
// one of aula-ui, as in the aula-cloud web app. The app (app.ts) gives it the values of the page
// and of the browser.

import type { Crash } from "aula-ui/crash";
import { bugReport } from "aula-ui/report";

import type { PlayerVoice } from "aula-engine/contract";

import { type BuildFacts, factsOf } from "./build-facts.ts";
import { uiStrings } from "./ui-catalog/index.ts";

/** What the report says. */
export interface PlayerReportFacts {
  /** What made the page, as Info shows it. */
  build: BuildFacts;
  /** The URL of the page: the project and the chapter. */
  url: string;
  /** The voice that is selected. Null before the page has a video. */
  voice: PlayerVoice | null | undefined;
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
      ...factsOf(uiStrings("en"), facts.voice, facts.build)
        .flat()
        .map(([name, value]) => [name.toLowerCase(), value] as const),
      ["page", facts.url],
      ["browser", facts.browser],
    ],
    crash: facts.crash,
    later: facts.later,
  });
}
