// The DOM of the MCP card view (aula-cloud-client/src/card.ts) and of the Storybook card stories:
// one card per video, with its title, project and draft (or published), and its Watch link. The
// view has the actions that a host gives it; it does no JSON-RPC itself.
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
    card.branches.length === 0
      ? "not published"
      : card.branches.map((branch) => `draft ${branch}`).join(" · ");
  return `${card.repository} · ${state}`;
}

/** The article of one card, with its link. */
export function cardView(card: Card, actions: CardActions): HTMLElement {
  const root = element("article", "card", "");
  root.append(element("h2", "title", card.title), element("p", "line", lineOf(card)));
  const link = element("a", "link", `Watch: ${card.link}`);
  link.href = card.link;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    actions.open(card.link);
  });
  root.append(link);
  return root;
}
