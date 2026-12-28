// The button Share of a published video or of a listed project, with its dialog: who can open the link,
// the link, and the code of the player of a public video.
import { Button, ClipboardText, LayerDialog } from "@cloudflare/kumo";
import { useState } from "react";

import type { Share, Visibility } from "./generated/contract.ts";
import { BAR_BUTTON } from "./top-bar.tsx";

/** Who can open the link. */
const WHO: Readonly<Record<Visibility, string>> = {
  private: "Only people who sign in",
  "public-unlisted": "Public: anyone with the link can watch",
  "public-listed": "Public: anyone can find it",
};

export function ShareButton({
  title,
  share,
  large,
}: {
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
          <LayerDialog.Description>{WHO[share.visibility]}</LayerDialog.Description>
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
