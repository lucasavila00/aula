// The way back to the page of all videos: the same button in the side panel and on a playlist page.
import { Button } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";

import { STRINGS } from "./data.ts";

export function AllVideosButton({ onClick }: { readonly onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      icon={<Icon name="caret-left" />}
      onClick={onClick}
      className="-ml-2.5 self-start px-2.5 text-kumo-subtle"
    >
      {STRINGS.library.allVideos}
    </Button>
  );
}
