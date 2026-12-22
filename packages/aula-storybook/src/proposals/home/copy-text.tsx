// A text to give to the agent, with its Copy button. The text wraps, so that a person can read all
// of it on a phone.
import { Button } from "@cloudflare/kumo";
import { useState } from "react";

export function CopyText({
  text,
  label,
  onCopy,
}: {
  readonly text: string;
  /** What the button copies, for a screen reader. */
  readonly label: string;
  readonly onCopy: (text: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-lg bg-kumo-tint py-2 pr-2 pl-4 upto640:pl-3">
      <span className="min-w-0 flex-1 text-[15px] leading-6 upto640:text-[14px] wrap-anywhere select-all">{text}</span>
      <Button
        variant="secondary"
        aria-label={copied ? "Copied" : label}
        onClick={() => {
          void onCopy(text).then(() => setCopied(true));
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
