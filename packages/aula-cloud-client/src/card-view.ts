// The DOM of the MCP card view (aula-cloud-client/src/card.ts) and of the Storybook card stories:
// one card per video, with its title, project and draft (or published), its Watch link, and the
// warning of an older aula. The view has the actions that a host gives it; it does no JSON-RPC
// itself.
import type { Card } from "aula-cloud-core";

/** What a card's link does: open the link. */
export interface CardActions {
  open(link: string): void;
}

/** One element with its class and text. */
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  content: string,
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = content;
  return made;
}

/** The line under the title of a card: its project and draft, or published. */
function lineOf(card: Card): string {
  if (card.kind === "main") return `${card.repository} · published`;
  const state =
    card.branches.length === 0 ? "not published" : card.branches.map((branch) => `draft ${branch}`).join(" · ");
  return `${card.repository} · ${state}`;
}

/** The classes of the root of the card view: the host's style variables, with a fallback for
 * each. It applies only to the card, not to the rest of the page that shows it. */
export const CARD_CLASS =
  "aula-card flex flex-col gap-2 bg-transparent [color-scheme:light_dark] [font-family:var(--font-sans,system-ui,sans-serif)] [font-size:var(--font-text-sm-size,14px)] [line-height:var(--font-text-sm-line-height,1.4)] text-[color:var(--color-text-primary,CanvasText)]";
/** The classes of the box of one card. */
const CARD_BOX =
  "card rounded-[var(--border-radius-lg,10px)] border-solid border-[color:var(--color-border-primary,color-mix(in_srgb,CanvasText_20%,transparent))] [border-width:var(--border-width-regular,1px)] bg-[color:var(--color-background-primary,Canvas)] px-[14px] py-[12px]";
/** The classes of the text lines of a card. */
export const CARD_RESULT =
  "result mx-0 mt-2 mb-0 whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-secondary,inherit)] empty:hidden";
/** The classes of a refused answer of the tool. */
export const CARD_REFUSED = "refused text-[color:var(--color-text-danger,#c62828)]";

/** The article of one card, with its link and its warning of an older aula. */
export function cardView(card: Card, actions: CardActions): HTMLElement {
  const root = element("article", CARD_BOX, "");
  root.append(
    element(
      "h2",
      "title m-0 wrap-anywhere [font-size:var(--font-heading-sm-size,16px)] [font-weight:var(--font-weight-semibold,600)]",
      card.title,
    ),
    element(
      "p",
      "line mx-0 mt-[2px] mb-2 wrap-anywhere text-[color:var(--color-text-secondary,color-mix(in_srgb,CanvasText_65%,transparent))]",
      lineOf(card),
    ),
  );
  if (card.kind === "commit" && card.behind != null && card.behind !== "") {
    root.append(
      element(
        "p",
        "behind mx-0 mt-0 mb-[10px] wrap-anywhere text-[color:var(--color-text-warning,#8a5a00)]",
        card.behind,
      ),
    );
  }
  const link = element(
    "a",
    "link wrap-anywhere underline-offset-2 text-[color:var(--color-text-link,LinkText)]",
    `Watch: ${card.link}`,
  );
  link.href = card.link;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    actions.open(card.link);
  });
  root.append(link);
  return root;
}
