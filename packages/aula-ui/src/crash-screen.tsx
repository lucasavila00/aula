// The error screen of the player and of the aula-cloud web app (#2266): the host's one handler of
// the page shows it in place of the whole page after an error that no code handled. It has the
// message with its `caused by:` lines, the place and the stack (crash.ts), a "Reload" button, and
// a "Copy a bug report" button with the same report in a closed block, for a browser that refuses
// the clipboard (report.ts). The host gives the text in its language, the report and the actions.
//
// Its box has the look of Kumo's `LayerDialog`, as the loading splash of the player has. It is not that
// component: there is no page behind it, and the box stays in the middle of a phone.
import { Button, Collapsible } from "@cloudflare/kumo";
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

const CODE = "m-0 rounded-lg bg-kumo-tint p-3 font-code text-[12px] leading-5 wrap-anywhere whitespace-pre-wrap";

/** The error screen of `crash`. */
export function CrashScreen({ crash, report, strings, reload, copy }: CrashScreenProps) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      role="alert"
      className="crash flex min-h-dvh items-center justify-center bg-page-canvas px-4 py-6 font-app text-[14px] leading-5 text-kumo-default"
    >
      <div className="flex max-h-[85dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-kumo-elevated p-1.5 shadow-lg ring ring-kumo-line">
        <div className="flex min-h-0 flex-col overflow-y-auto rounded-lg bg-kumo-base ring ring-kumo-fill">
          <h1 className="m-0 px-4 py-4 text-[16px] leading-6 font-medium text-pretty sm:px-4.5">{strings.stopped}</h1>
          <div className="flex flex-col gap-3 px-4 pt-0.5 pb-4 sm:px-4.5 sm:pb-4.5">
            <p className="message m-0 wrap-anywhere whitespace-pre-wrap text-kumo-danger">{crash.message}</p>
            {crash.place == null ? null : (
              <p className="place m-0 font-code text-[12px] wrap-anywhere text-kumo-subtle">
                {strings.atPlace(crash.place)}
              </p>
            )}
            {crash.stack.length === 0 ? null : <pre className={`stack ${CODE}`}>{crash.stack.join("\n")}</pre>}
            <Collapsible.Root className="report">
              <Collapsible.DefaultTrigger>{strings.bugReport}</Collapsible.DefaultTrigger>
              <Collapsible.Panel>
                <pre className={`mt-2 ${CODE}`}>{report}</pre>
              </Collapsible.Panel>
            </Collapsible.Root>
          </div>
        </div>
        <div className="flex flex-none items-center justify-between gap-2 pt-1.75">
          <Button
            variant="ghost"
            className="copy"
            onClick={() => {
              void copy(report).then(() => {
                setCopied(true);
              });
            }}
          >
            {copied ? strings.copied : strings.copyBugReport}
          </Button>
          <Button variant="primary" className="reload" onClick={reload}>
            {strings.reload}
          </Button>
        </div>
      </div>
    </div>
  );
}
