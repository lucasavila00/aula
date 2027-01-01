// The head of a page of aula-cloud and of a page of the list of the player: an optional small line
// with the type of the page, its title in large bold text, an optional line below it, and what the
// page has at the end of the line of the title (its primary button, its menu).
import type { ReactNode } from "react";

export function PageHeader({
  type,
  title,
  tag,
  below,
  stacked,
  children,
}: {
  /** "Project" or "Draft", and a badge. */
  readonly type?: ReactNode | null | undefined;
  readonly title: string;
  /** What is beside the title: a badge. */
  readonly tag?: ReactNode | null | undefined;
  readonly below?: ReactNode | null | undefined;
  /** On a phone, the children are below the title: they are too wide for the line of the title. */
  readonly stacked?: boolean | null | undefined;
  readonly children?: ReactNode | null | undefined;
}) {
  const header = (
    <header className={`flex items-start justify-between gap-4 ${stacked === true ? "upto640:flex-col" : ""}`}>
      <div className="flex max-w-full min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {/* The focus goes to the title of a new project (name-dialog.tsx of aula-cloud-client). */}
          <h1
            tabIndex={-1}
            className="m-0 min-w-0 text-[32px] leading-10 font-bold tracking-tight wrap-anywhere text-kumo-default outline-none upto640:text-[28px]"
          >
            {title}
          </h1>
          {tag}
        </div>
        {below}
      </div>
      {children != null && children !== false && <div className="flex min-h-10 flex-none items-center">{children}</div>}
    </header>
  );
  if (type == null) return header;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex h-6 items-center gap-2 font-medium text-kumo-subtle">{type}</div>
      {header}
    </div>
  );
}
