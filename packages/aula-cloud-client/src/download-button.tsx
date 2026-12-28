// The button Download of the page of a video, with the dialog that the item Download video of the menu of a video opens
// (prompts.ts).
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { PromptDialog } from "./prompt-dialog.tsx";
import { BAR_BUTTON } from "./top-bar.tsx";
import { DOWNLOAD_VIDEO, type PromptOf } from "./prompts.ts";

export function DownloadButton({
  capabilities,
  names,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly names: Pick<PromptOf, "project" | "it">;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        className={BAR_BUTTON}
        aria-label={DOWNLOAD_VIDEO.title}
        onClick={() => setOpen(true)}
      >
        Download
      </Button>
      <PromptDialog
        capabilities={capabilities}
        prompt={{ ...DOWNLOAD_VIDEO, text: DOWNLOAD_VIDEO.text(names) }}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
