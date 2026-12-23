// One MCP card state in Storybook: the card view of aula-cloud-client's card.ts, with the classes
// of the one Tailwind build of the repository (#2156).

import type { Card } from "../../../aula-cloud-client/src/generated/contract.ts";
import { CARD_CLASS, cardView } from "../../../aula-cloud-client/src/card-view.ts";

/** The style variables that a chat gives the card (`applyContext` of card.ts), from the page tokens:
 * the card then follows the mode of the toolbar. */
const HOST_STYLE =
  "[--color-background-primary:var(--aula-page-bg)] [--color-border-primary:var(--aula-page-line)] [--color-text-link:var(--aula-accent)] [--color-text-primary:var(--aula-page-fg)] [--color-text-secondary:var(--aula-page-fg-2)]";

export function CardFrame({ card }: { readonly card: Card }) {
  // A plain ref callback: React calls it on each render and it paints the card from nothing.
  const paint = (element: HTMLElement | null | undefined): void => {
    if (element == null) return;
    element.replaceChildren(
      cardView(card, {
        open: () => undefined,
        missing: () => undefined,
        play: async () => ({ refused: "Storybook plays no video." }),
      }),
    );
  };
  return (
    <div className={`max-w-[520px] p-4 ${HOST_STYLE}`}>
      <main className={CARD_CLASS} ref={paint} />
    </div>
  );
}
