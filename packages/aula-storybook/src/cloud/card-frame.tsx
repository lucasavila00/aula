// One MCP card state in Storybook: the card view of aula-cloud-client's card.ts, in the card's
// own stylesheet (`card.css`).
import type { Card } from "aula-cloud-core";

import { cardView } from "../../../aula-cloud-client/src/card-view.ts";

export function CardFrame({
  card,
  publishing,
}: {
  readonly card: Card;
  readonly publishing?: boolean | null | undefined;
}) {
  // A plain ref callback: React calls it on each render and it paints the card from nothing.
  const paint = (element: HTMLElement | null | undefined): void => {
    if (element == null) return;
    const view = cardView(card, {
      open: () => undefined,
      publish: () => undefined,
    });
    if (publishing === true) {
      view.result.textContent = "Publishing…";
      if (view.publish != null) view.publish.disabled = true;
    }
    element.replaceChildren(view.root);
  };
  return (
    <div style={{ padding: 16, maxWidth: 520 }}>
      <main className="aula-card" ref={paint} />
    </div>
  );
}
