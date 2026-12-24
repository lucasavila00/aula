// The button Share of a published video, with its dialog: who can open the link of the video, and the link.
import type { Capabilities } from "@beff/diy";
import { Button, LayerDialog } from "@cloudflare/kumo";
import { useState } from "react";

import type { ClipboardCapability } from "./capabilities.ts";
import { CopyText } from "./copy-text.tsx";
import type { Share as ShareOf } from "./generated/contract.ts";

export function Share({
  capabilities,
  title,
  share,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  /** The title of the video. */
  readonly title: string;
  readonly share: ShareOf;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" className="h-8 flex-none px-3 text-[14px]" onClick={() => setOpen(true)}>
        Share
      </Button>
      <LayerDialog open={open} onOpenChange={setOpen}>
        <LayerDialog.Content>
          <LayerDialog.Title>Share {title}</LayerDialog.Title>
          <LayerDialog.Description>
            {share.public ? "Anyone" : "People who sign in"} can open the link. It always plays the published version.
          </LayerDialog.Description>
          <LayerDialog.Body>
            <CopyText capabilities={capabilities} text={share.link} label="Copy the link" />
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
    </>
  );
}
