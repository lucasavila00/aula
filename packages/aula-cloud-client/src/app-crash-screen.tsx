// The error screen of the web app: the screen of aula-ui, the same as the player's, with the facts of the web app in its
// bug report. The root (root.tsx) shows it.
import type { Crash } from "aula-ui/crash";
import { CrashScreen, type CrashStrings } from "aula-ui/crash-screen";
import { bugReport } from "aula-ui/report";

const STRINGS: CrashStrings = {
  stopped: "The app stopped because of an error.",
  bugReport: "Bug report",
  reload: "Reload",
  copyBugReport: "Copy a bug report",
  copied: "Copied",
  atPlace: (place) => `at ${place}`,
};

/** What the bug report says of the page, and what the buttons of the screen do. */
export interface AppFacts {
  /** The version of aula that built the web app. */
  version: string;
  /** The URL of the page when the first error came. */
  url: string;
  /** `navigator.userAgent`. */
  browser: string;
  reload: () => void;
  /** Puts `text` on the clipboard. */
  copy: (text: string) => Promise<void>;
}

/** The error screen of the web app: `crash` stopped it, and `later` came after. */
export function AppCrashScreen({ crash, later, facts }: { crash: Crash; later: readonly Crash[]; facts: AppFacts }) {
  const report = bugReport({
    facts: [
      ["aula-cloud", facts.version],
      ["page", facts.url],
      ["browser", facts.browser],
    ],
    crash,
    later,
  });
  return <CrashScreen crash={crash} report={report} strings={STRINGS} reload={facts.reload} copy={facts.copy} />;
}
