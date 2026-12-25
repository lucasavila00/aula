// The head of the page of a commit and of a build: its title, its buttons, and the lines below them.
import { Text } from "@cloudflare/kumo";
import type { ReactNode } from "react";

/** On a phone, the buttons are below the title. */
export function ItemHead({
  title,
  actions,
  children,
}: {
  readonly title: ReactNode;
  readonly actions: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-[280px] wrap-anywhere">
          <Text variant="heading" size="lg" as="h1">
            {title}
          </Text>
        </div>
        <span className="flex flex-none items-center gap-2">{actions}</span>
      </div>
      {children}
    </header>
  );
}
