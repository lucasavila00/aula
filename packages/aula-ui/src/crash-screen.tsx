// The error screen of the player and of the aula-cloud web app (#2266): the host's one handler of
// the page shows it in place of the whole page after an error that no code handled. It has the
// message with its `caused by:` lines, the place and the stack (crash.ts), a "Reload" button, and
// a "Copy a bug report" button with the same report in a closed block, for a browser that refuses
// the clipboard (report.ts). The host gives the text in its language, the report and the actions.
import { useState } from "react";

import type { Crash } from "./crash.ts";

/** The text of the screen, in the language of the page. */
export interface CrashStrings {
  stopped: string;
  bugReport: string;
  reload: string;
  copyBugReport: string;
  copied: string;
  /** The line of the place, for example `at a.ts:1:1`. */
  atPlace: (place: string) => string;
}

export interface CrashScreenProps {
  crash: Crash;
  /** The bug report, with the errors so far. */
  report: string;
  strings: CrashStrings;
  reload: () => void;
  /** Puts `text` on the clipboard. A refusal goes up to the host's handler: the next report has
   * it. */
  copy: (text: string) => Promise<void>;
}

const BUTTON = "rounded-m px-[calc(var(--aula-space-4)_+_var(--aula-space-1))] py-aula-2";

/** The error screen of `crash`. */
export function CrashScreen({ crash, report, strings, reload, copy }: CrashScreenProps) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="alert" className="crash m-auto max-w-[48rem] overflow-y-auto p-8">
      <h1 className="mb-aula-4 text-[1.25rem] font-semibold">{strings.stopped}</h1>
      <p className="message whitespace-pre-wrap text-error">{crash.message}</p>
      {crash.place == null ? null : (
        <p className="place mt-aula-2 font-[ui-monospace,monospace] text-[0.9rem] wrap-anywhere">
          {strings.atPlace(crash.place)}
        </p>
      )}
      {crash.stack.length === 0 ? null : (
        <pre className="stack mt-aula-4 whitespace-pre-wrap wrap-anywhere rounded-m bg-page-hover p-aula-3 text-[0.8rem] text-error">
          {crash.stack.join("\n")}
        </pre>
      )}
      <details className="report mt-aula-4 text-[0.9rem]">
        <summary className="cursor-pointer">{strings.bugReport}</summary>
        <pre className="mt-aula-2 whitespace-pre-wrap wrap-anywhere rounded-m bg-page-hover p-aula-3 text-[0.8rem]">
          {report}
        </pre>
      </details>
      <div className="buttons mt-[calc(var(--aula-space-4)_+_var(--aula-space-2))] flex items-center gap-aula-3">
        <button type="button" className={`reload border-0 bg-accent text-page-bg ${BUTTON}`} onClick={reload}>
          {strings.reload}
        </button>
        <button
          type="button"
          className={`copy border border-accent text-accent ${BUTTON}`}
          onClick={() => {
            void copy(report).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? strings.copied : strings.copyBugReport}
        </button>
      </div>
    </div>
  );
}
