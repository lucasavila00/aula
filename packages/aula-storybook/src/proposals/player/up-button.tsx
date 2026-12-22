// The way one level up: from a video to its playlist, and from a playlist to all videos.
import { Button } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";

export function UpButton({ to, onClick }: { readonly to: string; readonly onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      icon={<Icon name="caret-left" />}
      onClick={onClick}
      className="-ml-2.5 max-w-full self-start px-2.5 text-kumo-subtle"
    >
      <span className="truncate">{to}</span>
    </Button>
  );
}
