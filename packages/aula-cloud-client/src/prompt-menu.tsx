// The "…" menu of a playlist and of a video: what a person can ask the agent (prompts.ts). Each item opens
// the dialog of its prompt.
import type { Capabilities } from "@beff/diy";
import { DropdownMenu } from "@cloudflare/kumo";

import type { ClipboardCapability } from "./capabilities.ts";
import { MoreMenu } from "./more-menu.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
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
  const { ask, dialog } = usePromptDialog(capabilities);
  return (
    <>
      <MoreMenu name={name}>
        {prompts.map((one) => (
          <DropdownMenu.Item key={one.item} onClick={() => ask({ ...one, text: one.text(names) })}>
            {one.item}
          </DropdownMenu.Item>
        ))}
      </MoreMenu>
      {dialog}
    </>
  );
}
