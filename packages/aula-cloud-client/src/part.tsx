// A part of a page: a Kumo layer card with its title.
import { LayerCard } from "@cloudflare/kumo";
import type { ReactNode } from "react";

export function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-label={title}>
      <LayerCard>
        <LayerCard.Secondary>
          <h2 className="m-0 text-[14px] leading-5 font-medium text-kumo-strong">{title}</h2>
        </LayerCard.Secondary>
        <LayerCard.Primary className="flex flex-col gap-3 pr-4">{children}</LayerCard.Primary>
      </LayerCard>
    </section>
  );
}
