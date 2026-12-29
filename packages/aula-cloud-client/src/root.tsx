// The root of the web app (#2266): the page that Inertia gives, or the error screen of aula-ui in
// its place, the same screen as the player's. The entry (main.tsx) has the one handler of the page
// (AGENTS.md, "Errors"): it gives each `error` and `unhandledrejection` event of the window to the
// root. An error in a page component (its render or an effect) unmounts the page, and React gives
// it to the root (`onUncaughtError`). The first error shows the screen; each later error goes into
// its bug report. The page does not come back: the person reloads.
import { type Crash, crashOf, ForeignError, placeStack, placeText } from "aula-ui/crash";
import { CrashScreen, type CrashStrings } from "aula-ui/crash-screen";
import { bugReport } from "aula-ui/report";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";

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

/** The page: its URL now (a visit of Inertia changes it), and the other facts. */
export type AppPage = Omit<AppFacts, "url"> & {
  url: () => string;
  /** Whether `error` is of a file that did not load, and waits for the answer of the server (missing-chunks.ts). A component that
   * loads its file later (`lazy`) gives React this error. */
  waits: (error: unknown) => boolean;
};

/** The `error` event of the window, as the root reads it. */
type ErrorEventFields = Pick<ErrorEvent, "error" | "message" | "filename" | "lineno" | "colno">;

/** What the entry gives to the root. */
export interface AppRoot {
  /** Shows the page of Inertia, while no error went up. */
  show(app: ReactNode): void;
  /** An `error` event of the window. */
  error(event: ErrorEventFields): void;
  /** The reason of an `unhandledrejection` event of the window. */
  rejection(reason: unknown): void;
}

/** The root of the web app in `#app` of `document`. */
export function appRoot(document: Document, page: AppPage): AppRoot {
  const element = document.getElementById("app");
  if (element == null) throw new Error("the page of the web app has no #app element");
  let app: ReactNode = null;
  let url = "";
  const crashes: Crash[] = [];
  const paint = (): void => {
    const [first, ...later] = crashes;
    root.render(first == null ? app : <AppCrashScreen crash={first} later={later} facts={{ ...page, url }} />);
  };
  const crashed = (crash: Crash): void => {
    if (crashes.length === 0) url = page.url();
    crashes.push(crash);
    paint();
  };
  const root = createRoot(element, {
    onUncaughtError: (error) => {
      if (!page.waits(error)) crashed(crashOf(error, null));
    },
  });
  return {
    show: (next) => {
      app = next;
      paint();
    },
    error: (event) => {
      // An error event with no Error: a script of another origin, or one that did not load.
      const error: unknown =
        event.error instanceof Error
          ? event.error
          : new ForeignError(event.message, placeStack(event.filename, event.lineno, event.colno));
      crashed(crashOf(error, placeText(event.filename, event.lineno, event.colno)));
    },
    rejection: (reason) => {
      crashed(crashOf(reason, null));
    },
  };
}
