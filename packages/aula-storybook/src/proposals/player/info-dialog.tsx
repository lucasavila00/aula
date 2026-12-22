// The Info dialog of the player: who made the video, and the voice that it plays with.
import { LayerDialog } from "@cloudflare/kumo";

import { fill } from "../../../../aula-player/src/ui-catalog/index.ts";
import { STRINGS } from "./data.ts";

export function InfoDialog({
  voice,
  open,
  onOpenChange,
}: {
  readonly voice: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange}>
      <LayerDialog.Content size="sm" closeLabel={STRINGS.menu.close}>
        <LayerDialog.Title>{STRINGS.menu.info}</LayerDialog.Title>
        <LayerDialog.Body>
          <p className="m-0">{STRINGS.menu.madeWith}</p>
          <p className="m-0 text-kumo-subtle">{fill(STRINGS.menu.voiceTag, { voice })}</p>
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
