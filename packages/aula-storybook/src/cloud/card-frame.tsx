// One MCP card state in Storybook: the card view of aula-cloud-client's card.ts, with the classes
// of the one Tailwind build of the repository (#2156).
import type { Card } from "aula-cloud-core";

import { CARD_CLASS, cardView } from "../../../aula-cloud-client/src/card-view.ts";

export function CardFrame({ card }: { readonly card: Card }) {
  // A plain ref callback: React calls it on each render and it paints the card from nothing.
  const paint = (element: HTMLElement | null | undefined): void => {
    if (element == null) return;
    element.replaceChildren(
      cardView(card, { open: () => undefined, play: async () => ({ refused: "Storybook plays no video." }) }),
    );
  };
  return (
    <div className="max-w-[520px] p-4">
      <main className={CARD_CLASS} ref={paint} />
    </div>
  );
}
