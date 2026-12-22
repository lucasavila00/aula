// The head of a page of aula-cloud and of a page of the list of the player: the title of the page in
// large bold text, an optional line below it, and what the page has at the end of the line of the
// title (one primary button, or the menu of the project).
import type { ReactNode } from "react";

export function PageHeader({
  title,
  below,
  stacked,
  children,
}: {
  readonly title: string;
  readonly below?: ReactNode | null | undefined;
  /** On a phone, the children are below the title: they are too wide for the line of the title. */
  readonly stacked?: boolean | null | undefined;
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <header className={`flex items-start justify-between gap-4 ${stacked === true ? "upto640:flex-col" : ""}`}>
      <div className="flex min-w-0 flex-col gap-1">
        {/* The focus goes to the title of a new project (new-project-dialog.tsx). */}
        <h1
          tabIndex={-1}
          className="m-0 text-[32px] leading-10 font-bold tracking-tight wrap-anywhere text-kumo-default outline-none upto640:text-[28px]"
        >
          {title}
        </h1>
        {below}
      </div>
      {children != null && <div className="flex h-10 flex-none items-center">{children}</div>}
    </header>
  );
}
