// The "…" button of a project, a playlist, a video, a draft, a version, a commit and a build, and its
// menu with the actions that are not the main one.
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import type { ReactNode } from "react";

export function MoreMenu({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            shape="square"
            icon={<Icon name="dots" className="size-5" />}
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
