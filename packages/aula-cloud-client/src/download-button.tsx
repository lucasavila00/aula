// The button Download of the page of a video, with the dialog that the item Download video of the menu of a video opens
// (prompts.ts).
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { PromptDialog } from "./prompt-dialog.tsx";
import { BAR_BUTTON } from "./top-bar.tsx";
import { downloadVideo, type VideoNames } from "./prompts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function DownloadButton({
  capabilities,
  strings,
  names,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly names: VideoNames;
}) {
  const [open, setOpen] = useState(false);
  const prompt = downloadVideo(strings, names);
  return (
    <>
      <Button variant="secondary" className={BAR_BUTTON} aria-label={prompt.title} onClick={() => setOpen(true)}>
        {strings.prompts.download.button}
      </Button>
      <PromptDialog capabilities={capabilities} strings={strings} prompt={prompt} open={open} onOpenChange={setOpen} />
    </>
  );
}
