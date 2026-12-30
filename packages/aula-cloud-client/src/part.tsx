// A part of a page: a Kumo layer card with its title.
import { Collapsible, LayerCard } from "@cloudflare/kumo";
import type { ReactNode } from "react";

const TITLE = "m-0 text-[14px] leading-5 font-medium text-kumo-strong";
const COUNT = "text-[14px] leading-5 font-normal text-kumo-subtle";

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

/** The level of the title of a part: 3 when the part is below another title. */
type Level = 2 | 3;

/** A part whose rows go from side to side. */
export function RowsPart({
  level,
  title,
  count,
  action,
  children,
}: {
  readonly level: Level;
  readonly title: string;
  /** How many rows it has, beside the title. */
  readonly count?: string | null | undefined;
  /** A small button at the right of the title. */
  readonly action?: ReactNode | null | undefined;
  readonly children: ReactNode;
}) {
  const Title = `h${level}` as const;
  return (
    <section aria-label={title}>
      {/* `overflow-clip`: with `overflow-hidden`, a sticky row does not stay at the top of the window. */}
      <LayerCard className="overflow-clip">
        <LayerCard.Secondary className="flex items-center gap-2">
          <Title className={TITLE}>{title}</Title>
          {count != null && <span className={COUNT}>{count}</span>}
          {action != null && <span className="-my-1.5 -mr-2 ml-auto flex-none">{action}</span>}
        </LayerCard.Secondary>
        <LayerCard.Primary className="gap-0 overflow-clip p-0">{children}</LayerCard.Primary>
      </LayerCard>
    </section>
  );
}

/** A part whose rows show after a click on its title. The find of the browser opens it. */
export function ClosedRowsPart({
  level,
  title,
  count,
  children,
}: {
  readonly level: Level;
  readonly title: string;
  readonly count: string;
  readonly children: ReactNode;
}) {
  const Title = `h${level}` as const;
  return (
    <section aria-label={title}>
      <Collapsible.Root render={<LayerCard />}>
        <LayerCard.Secondary>
          <Title className={TITLE}>
            <Collapsible.DefaultTrigger className="min-h-5 gap-2 text-kumo-strong">
              {title} <span className={COUNT}>{count}</span>
            </Collapsible.DefaultTrigger>
          </Title>
        </LayerCard.Secondary>
        <Collapsible.Panel hiddenUntilFound>
          <LayerCard.Primary className="gap-0 overflow-clip p-0">{children}</LayerCard.Primary>
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  );
}
