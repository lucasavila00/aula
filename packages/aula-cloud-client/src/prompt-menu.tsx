// The "…" menu of a playlist and of a video: what a person can ask the agent (prompts.ts). Each item opens
// the dialog of its prompt.
import type { Capabilities } from "@beff/diy";
import { DropdownMenu } from "@cloudflare/kumo";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { MoreMenu } from "./more-menu.tsx";
import { PromptDialog } from "./prompt-dialog.tsx";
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
      <PromptDialog
        capabilities={capabilities}
        prompt={prompt == null ? null : { ...prompt, text: prompt.text(names) }}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
