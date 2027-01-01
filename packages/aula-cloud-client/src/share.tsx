// The button Share of a published video or of a listed project, with its dialog: who can open the link,
// the link, and the code of the player of a public video.
import { Button, ClipboardText, LayerDialog } from "@cloudflare/kumo";
import { useState } from "react";

import type { Share } from "./generated/contract.ts";
import { BAR_BUTTON } from "./top-bar.tsx";
import { VisibilityBadge } from "./visibility.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function ShareButton({
  strings,
  title,
  share,
  large,
}: {
  readonly strings: CloudStrings;
  /** The title of the page. */
  readonly title: string;
  readonly share: Share;
  /** In the head of a page, not in the top bar. */
  readonly large?: boolean | null | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        {...(large === true ? { size: "lg" } : { className: BAR_BUTTON })}
        onClick={() => setOpen(true)}
      >
        Share
      </Button>
      <LayerDialog open={open} onOpenChange={setOpen}>
        <LayerDialog.Content>
          <LayerDialog.Title>Share {title}</LayerDialog.Title>
          <LayerDialog.Description>
            <span className="flex flex-wrap items-center gap-2">
              <VisibilityBadge strings={strings} visibility={share.visibility} />
              {strings.visibilityMeans[share.visibility]}
            </span>
          </LayerDialog.Description>
          <LayerDialog.Body>
            <ClipboardText className="contain-inline-size" text={share.link} labels={{ copyAction: "Copy the link" }} />
            {share.embed != null && (
              <>
                <p className="mt-4 mb-2 text-kumo-subtle">Show the video on another site</p>
                <ClipboardText
                  className="contain-inline-size"
                  text={share.embed}
                  labels={{ copyAction: "Copy the code of the player" }}
                />
              </>
            )}
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
    </>
  );
}
