// The ⋯ menu of a project, in its panel of the home page and on its own page.
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";

export function ProjectMenu({ name }: { readonly name: string }) {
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
        <DropdownMenu.Item>Rename</DropdownMenu.Item>
        <DropdownMenu.Item variant="danger">Archive</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
