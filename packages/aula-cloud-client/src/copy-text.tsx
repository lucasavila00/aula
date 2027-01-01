// The box with a text to give to the agent, and its button Copy: in the steps to connect an agent and in
// the dialog of a prompt.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** A prompt, with its Copy button. The text wraps, so a person can read all of
 * it on a phone. */
export function CopyText({
  capabilities,
  strings,
  text,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly text: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-lg bg-kumo-tint py-2 pr-2 pl-4 upto640:pl-3">
      <span className="min-w-0 flex-1 text-[15px] leading-6 wrap-anywhere whitespace-pre-wrap select-all upto640:text-[14px]">
        {text}
      </span>
      <Button
        variant="secondary"
        className="self-start"
        aria-label={copied ? strings.about.copied : strings.prompts.copy}
        onClick={() => {
          void capabilities.clipboard.writeText(text).then(() => {
            setCopied(true);
          });
        }}
      >
        {copied ? strings.about.copied : strings.about.copy}
      </Button>
    </div>
  );
}
