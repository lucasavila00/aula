// What the page of a project with nothing published says: the two steps to its first video, each with a text to copy.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { type ReactNode, useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { SURFACE } from "aula-ui/surface";

/** A text to give to the agent, with its Copy button. The text wraps, so a person can read all of
 * it on a phone. */
function CopyText({
  capabilities,
  text,
  label,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly text: string;
  /** What the button copies, for a screen reader. */
  readonly label: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-lg bg-kumo-tint py-2 pr-2 pl-4 upto640:pl-3">
      <span className="min-w-0 flex-1 text-[15px] leading-6 wrap-anywhere select-all upto640:text-[14px]">{text}</span>
      <Button
        variant="secondary"
        aria-label={copied ? "Copied" : label}
        onClick={() => {
          void capabilities.clipboard.writeText(text).then(() => {
            setCopied(true);
          });
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function Step({
  title,
  text,
  children,
}: {
  readonly title: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 border-t border-kumo-interact p-6 first:border-t-0 upto640:p-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[17px] leading-6 font-semibold">{title}</h2>
        <p className="m-0 text-kumo-subtle">{text}</p>
      </div>
      {children}
    </li>
  );
}

export function FirstVideo({
  capabilities,
  name,
  connector,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  /** The name of the project. */
  readonly name: string;
  /** The URL of the MCP server of the app. */
  readonly connector: string;
}) {
  return (
    <ol className={`m-0 max-w-[720px] list-none rounded-xl p-0 ${SURFACE}`}>
      <Step
        title="1. Connect Claude"
        text="In Claude, add a custom connector with this address. You do this one time for all projects."
      >
        <CopyText capabilities={capabilities} text={connector} label="Copy the address" />
      </Step>
      <Step title="2. Ask for a video" text="Change the subject to yours. The new video goes to Drafts.">
        <CopyText
          capabilities={capabilities}
          text={`Make a video about strong passwords in the project “${name}”.`}
          label="Copy the sentence"
        />
      </Step>
    </ol>
  );
}
