// A part of a page: a Kumo layer card with its title.
import { LayerCard } from "@cloudflare/kumo";
import type { ReactNode } from "react";

const TITLE = "m-0 text-[14px] leading-5 font-medium text-kumo-strong";

export function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-label={title}>
      <LayerCard>
        <LayerCard.Secondary>
          <h2 className={TITLE}>{title}</h2>
        </LayerCard.Secondary>
        <LayerCard.Primary className="flex flex-col gap-3 pr-4">{children}</LayerCard.Primary>
      </LayerCard>
    </section>
  );
}

/** A part whose rows go from side to side. */
export function RowsPart({
  title,
  count,
  action,
  children,
}: {
  readonly title: string;
  /** How many rows it has, beside the title. */
  readonly count?: string | null | undefined;
  /** A small button at the right of the title. */
  readonly action?: ReactNode | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      {/* `overflow-clip`: with `overflow-hidden`, a sticky row does not stay at the top of the window. */}
      <LayerCard className="overflow-clip">
        <LayerCard.Secondary className="flex items-center gap-2">
          <h2 className={TITLE}>{title}</h2>
          {count != null && <span className="text-[14px] leading-5 font-normal text-kumo-subtle">{count}</span>}
          {action != null && <span className="-my-1.5 -mr-2 ml-auto flex-none">{action}</span>}
        </LayerCard.Secondary>
        <LayerCard.Primary className="gap-0 overflow-clip p-0">{children}</LayerCard.Primary>
      </LayerCard>
    </section>
  );
}

/** The main link of a row: a click on the row opens it. The other links of the row are above it (`relative`). */
export const WHOLE_ROW =
  "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-solid focus-visible:after:outline-kumo-brand";
