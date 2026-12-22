// The error screens in the frame of the dialog: the app stopped because of an error, and the page
// changed after a new version of the site.
import { Button, Collapsible } from "@cloudflare/kumo";
import type { Crash } from "aula-ui/crash";
import { useState } from "react";

import { fill } from "../../../../aula-player/src/ui-catalog/index.ts";
import { STRINGS } from "./data.ts";
import { Frame } from "./frame.tsx";

const CODE = "m-0 rounded-lg bg-kumo-tint p-3 font-code text-[12px] leading-5 wrap-anywhere whitespace-pre-wrap";

export function ErrorScreen({
  crash,
  report,
  onReload,
  onCopy,
}: {
  readonly crash: Crash;
  readonly report: string;
  readonly onReload: () => void;
  readonly onCopy: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Frame
      wide
      role="alert"
      title={STRINGS.crash.stopped}
      actions={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onCopy();
              setCopied(true);
            }}
          >
            {copied ? STRINGS.crash.copied : STRINGS.crash.copyBugReport}
          </Button>
          <Button variant="primary" onClick={onReload}>
            {STRINGS.crash.reload}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="m-0 wrap-anywhere whitespace-pre-wrap text-kumo-danger">{crash.message}</p>
        {crash.place != null && (
          <p className="m-0 font-code text-[12px] wrap-anywhere text-kumo-subtle">
            {fill(STRINGS.crash.atPlace, { place: crash.place })}
          </p>
        )}
        {crash.stack.length > 0 && <pre className={CODE}>{crash.stack.join("\n")}</pre>}
        <Collapsible.Root>
          <Collapsible.DefaultTrigger>{STRINGS.crash.bugReport}</Collapsible.DefaultTrigger>
          <Collapsible.Panel>
            <pre className={`${CODE} mt-2`}>{report}</pre>
          </Collapsible.Panel>
        </Collapsible.Root>
      </div>
    </Frame>
  );
}

export function PageChanged({ onReload }: { readonly onReload: () => void }) {
  return (
    <Frame
      role="alert"
      title={STRINGS.crash.staleTitle}
      actions={
        <Button variant="primary" onClick={onReload} className="ml-auto">
          {STRINGS.crash.reload}
        </Button>
      }
    >
      <p className="m-0">{STRINGS.crash.staleMessage}</p>
    </Frame>
  );
}
