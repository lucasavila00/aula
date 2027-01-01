// The "…" menu of a playlist and of a video: what a person can ask the agent (prompts.ts). Each item opens
// the dialog of its prompt. The page Narration has the button "Ask your agent" with such a menu.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { RobotIcon } from "@phosphor-icons/react";

import type { ClipboardCapability } from "./capabilities.ts";
import { MoreMenu } from "./more-menu.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { type Prompt, type PromptText, soundPrompts } from "./prompts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The items of `prompts`. */
function PromptItems({
  prompts,
  onAsk,
}: {
  readonly prompts: readonly Prompt[];
  readonly onAsk: (prompt: PromptText) => void;
}) {
  return prompts.map((one) => (
    <DropdownMenu.Item key={one.item} onClick={() => onAsk(one)}>
      {one.item}
    </DropdownMenu.Item>
  ));
}

export function PromptMenu({
  capabilities,
  strings,
  label,
  prompts,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly strings: CloudStrings;
  /** The name of the button, for a screen reader: "More about the playlist Bonds". */
  readonly label: string;
  readonly prompts: readonly Prompt[];
}) {
  const { ask, dialog } = usePromptDialog(capabilities, strings);
  return (
    <>
      <MoreMenu label={label}>
        <PromptItems prompts={prompts} onAsk={ask} />
      </MoreMenu>
      {dialog}
    </>
  );
}

/** The button "Ask your agent" of the page Narration of the organization `org`. */
export function AskAboutSounds({
  capabilities,
  strings,
  org,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly strings: CloudStrings;
  readonly org: string;
}) {
  const { ask, dialog } = usePromptDialog(capabilities, strings);
  return (
    <>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button variant="primary" icon={<RobotIcon size={16} aria-hidden="true" />}>
              {strings.prompts.askYourAgent}
            </Button>
          }
        />
        <DropdownMenu.Content align="end" sideOffset={6}>
          <PromptItems prompts={soundPrompts(strings, org)} onAsk={ask} />
        </DropdownMenu.Content>
      </DropdownMenu>
      {dialog}
    </>
  );
}
