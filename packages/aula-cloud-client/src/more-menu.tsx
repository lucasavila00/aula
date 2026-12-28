// The "…" button of a playlist, a video, a draft, a version, a commit, a build, an issue, a comment and a
// narration URL, and its menu with the actions that are not the main one.
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { DotsThreeIcon } from "@phosphor-icons/react";
import type { ReactNode, Ref } from "react";

export function MoreMenu({
  name,
  button,
  children,
}: {
  /** What the menu is about, for a screen reader: "the comment of ana@example.com". */
  readonly name: string;
  /** The "…" button. */
  readonly button?: Ref<HTMLButtonElement> | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            {...(button == null ? {} : { ref: button })}
            variant="ghost"
            shape="square"
            icon={<DotsThreeIcon aria-hidden="true" size={20} />}
            aria-label={`More about ${name}`}
          />
        }
      />
      <DropdownMenu.Content align="end" sideOffset={6}>
        {children}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
