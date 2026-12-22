// The frame of the dialog of aula-cloud, as plain HTML with classes: the loading screen shows before
// any script of the page, so it cannot use Kumo's `LayerDialog`. The classes are those of
// `LayerDialog` and of its `LayerCard`. The frame is in the middle of a phone too, and not a sheet at its
// bottom: there is no page behind it.
import type { ReactNode } from "react";

import { PAGE } from "./look.ts";

export function Frame({
  title,
  wide,
  role,
  actions,
  children,
}: {
  readonly title: ReactNode;
  /** The wide dialog of Kumo (`base`), and not the small one. */
  readonly wide?: boolean | null | undefined;
  readonly role: "status" | "alert";
  readonly actions?: ReactNode | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={`${PAGE} flex items-center justify-center px-4 py-6`}>
      <div
        role={role}
        className={`flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-xl bg-kumo-elevated p-1.5 shadow-lg ring ring-kumo-line ${
          wide === true ? "max-w-xl" : "max-w-md"
        }`}
      >
        <div className="flex min-h-0 flex-col overflow-y-auto rounded-lg bg-kumo-base ring ring-kumo-fill">
          <h1 className="m-0 px-4 py-4 text-[16px] leading-6 font-medium text-pretty sm:px-4.5">{title}</h1>
          <div className="px-4 pt-0.5 pb-4 sm:px-4.5 sm:pb-4.5">{children}</div>
        </div>
        {actions != null && <div className="flex flex-none items-center justify-between gap-2 pt-1.75">{actions}</div>}
      </div>
    </div>
  );
}
