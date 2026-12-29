// The "…" menu of a playlist and of a video: what a person can ask the agent (prompts.ts). Each item opens
// the dialog of its prompt. The page Narration has the button "Ask your agent" with such a menu.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { RobotIcon } from "@phosphor-icons/react";

import type { ClipboardCapability } from "./capabilities.ts";
import { MoreMenu } from "./more-menu.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { type Prompt, type PromptOf, type PromptText, SOUND_PROMPTS } from "./prompts.ts";

/** The items of `prompts`. */
function PromptItems<Names>({
  prompts,
  names,
  onAsk,
}: {
  readonly prompts: readonly Prompt<Names>[];
  readonly names: Names;
  readonly onAsk: (prompt: PromptText) => void;
}) {
  return prompts.map((one) => (
    <DropdownMenu.Item key={one.item} onClick={() => onAsk({ ...one, text: one.text(names) })}>
      {one.item}
    </DropdownMenu.Item>
  ));
}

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
        <PromptItems prompts={prompts} names={names} onAsk={ask} />
      </MoreMenu>
      {dialog}
    </>
  );
}

/** The button "Ask your agent" of the page Narration of the organization `org`. */
export function AskAboutSounds({
  capabilities,
  org,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly org: string;
}) {
  const { ask, dialog } = usePromptDialog(capabilities);
  return (
    <>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button variant="primary" icon={<RobotIcon size={16} aria-hidden="true" />}>
              Ask your agent
            </Button>
          }
        />
        <DropdownMenu.Content align="end" sideOffset={6}>
          <PromptItems prompts={SOUND_PROMPTS} names={{ org }} onAsk={ask} />
        </DropdownMenu.Content>
      </DropdownMenu>
      {dialog}
    </>
  );
}
