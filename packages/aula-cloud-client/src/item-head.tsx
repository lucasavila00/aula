// The head of the page of a commit and of a run: its title with the tag of the page, its buttons, and the lines below them.
import { Text } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import { type PageKind, PageTag } from "./page-tag.tsx";

/** On a phone, the buttons are below the title. */
export function ItemHead({
  title,
  kind,
  actions,
  children,
}: {
  readonly title: ReactNode;
  readonly kind: PageKind;
  readonly actions: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-[280px] items-baseline gap-2.5 wrap-anywhere">
          <Text variant="heading" size="lg" as="h1">
            {title}
          </Text>
          <PageTag kind={kind} place="title" />
        </div>
        <span className="flex flex-none items-center gap-2">{actions}</span>
      </div>
      {children}
    </header>
  );
}
