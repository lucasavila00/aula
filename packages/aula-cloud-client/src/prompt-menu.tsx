// The "…" menu of a playlist and of a video: what a person can ask the agent (prompts.ts). Each item opens
// a dialog with the prompt to copy.
import type { Capabilities } from "@beff/diy";
import { DropdownMenu, LayerDialog } from "@cloudflare/kumo";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import { MoreMenu } from "./more-menu.tsx";
import type { Prompt, PromptOf } from "./prompts.ts";

export function PromptMenu({
  capabilities,
  name,
  prompts,
  names,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  /** What the menu is about, for a screen reader: "the playlist Bonds". */
  readonly name: string;
  readonly prompts: readonly Prompt[];
  readonly names: PromptOf;
}) {
  const [open, setOpen] = useState(false);
  /** The prompt of the dialog. It stays while the dialog closes. */
  const [prompt, setPrompt] = useState<Prompt | null | undefined>(null);
  return (
    <>
      <MoreMenu name={name}>
        {prompts.map((one) => (
          <DropdownMenu.Item
            key={one.item}
            onClick={() => {
              setPrompt(one);
              setOpen(true);
            }}
          >
            {one.item}
          </DropdownMenu.Item>
        ))}
      </MoreMenu>
      <LayerDialog open={open} onOpenChange={setOpen}>
        <LayerDialog.Content>
          <LayerDialog.Title>{prompt?.title}</LayerDialog.Title>
          <LayerDialog.Description>
            {prompt?.description ?? "Your agent makes this change in a draft. You then review it and publish it."}
          </LayerDialog.Description>
          <LayerDialog.Body>
            {prompt != null && (
              <div className="flex flex-col gap-3">
                <CopyText capabilities={capabilities} text={prompt.text(names)} label="Copy the prompt" />
                {prompt.example != null && (
                  <p className="m-0 text-[14px] leading-5 text-kumo-subtle">{prompt.example}</p>
                )}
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
    </>
  );
}
