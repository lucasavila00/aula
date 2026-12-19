// One MCP card state in Storybook: the card view of aula-cloud-client's card.ts, in the card's
// own stylesheet (`card.css`).
import type { Card } from "aula-cloud-core";

import { cardView } from "../../../aula-cloud-client/src/card-view.ts";

export function CardFrame({ card }: { readonly card: Card }) {
  // A plain ref callback: React calls it on each render and it paints the card from nothing.
  const paint = (element: HTMLElement | null | undefined): void => {
    if (element == null) return;
    element.replaceChildren(cardView(card, { open: () => undefined }));
  };
  return (
    <div style={{ padding: 16, maxWidth: 520 }}>
      <main className="aula-card" ref={paint} />
    </div>
  );
}
