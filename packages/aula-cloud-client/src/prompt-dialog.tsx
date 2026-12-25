// The dialog with a prompt to copy (prompts.ts): of an item of a "…" menu, of a comment, and of a thread of a
// draft.
import type { Capabilities } from "@beff/diy";
import { Button, LayerDialog, Text } from "@cloudflare/kumo";
import { RobotIcon } from "@phosphor-icons/react";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import { MessageAction } from "./message.tsx";
import type { PromptText } from "./prompts.ts";

export function PromptDialog({
  capabilities,
  prompt,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  /** None before the first opening. */
  readonly prompt: PromptText | null | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange}>
      <LayerDialog.Content>
        <LayerDialog.Title>{prompt?.title}</LayerDialog.Title>
        <LayerDialog.Description>
          {prompt?.description ?? "Your agent makes this change in a draft. You then review it and publish it."}
        </LayerDialog.Description>
        <LayerDialog.Body>
          {prompt != null && (
            <div className="flex flex-col gap-3">
              <CopyText capabilities={capabilities} text={prompt.text} label="Copy the prompt" />
              {prompt.example != null && <Text variant="secondary">{prompt.example}</Text>}
              {prompt.options != null && (
                <div className="text-[14px] leading-5 text-kumo-subtle">
                  <p className="m-0">You can also ask for:</p>
                  <ul className="m-0 mt-1 list-disc pl-5">
                    {prompt.options.map((option) => (
                      <li key={option}>{option}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The action **Ask agent** of a comment or of a thread, with the dialog of its prompt. */
export function AskAgent({
  capabilities,
  prompt,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly prompt: PromptText;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <MessageAction icon={RobotIcon} name="Ask agent" onClick={() => setOpen(true)} />
      <PromptDialog capabilities={capabilities} prompt={prompt} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** The button **Ask agent**: the main action of a page, with the dialog of its prompt. */
export function AskAgentButton({
  capabilities,
  prompt,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly prompt: PromptText;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" size="sm" icon={<RobotIcon size={14} />} onClick={() => setOpen(true)}>
        Ask agent
      </Button>
      <PromptDialog capabilities={capabilities} prompt={prompt} open={open} onOpenChange={setOpen} />
    </>
  );
}
