// Level 1 of a page: its title, and what the page has at the end of the same line (one primary
// button, or the menu of a project).
import type { ReactNode } from "react";

export function PageHeader({
  title,
  children,
}: {
  readonly title: string;
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <header className="flex items-center justify-between gap-4">
      <h1 className="m-0 min-w-0 text-[32px] leading-10 font-bold tracking-tight text-kumo-default upto640:text-[28px]">
        {title}
      </h1>
      {children}
    </header>
  );
}
