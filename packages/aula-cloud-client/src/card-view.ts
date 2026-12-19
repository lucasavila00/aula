// The DOM of the MCP card view of the tool show (aula-cloud-client/src/card.ts) and of the
// Storybook card stories: one card per video, with Open, and Publish for a commit. The view has
// the actions that a host gives it; it does no JSON-RPC itself.
import type { Card } from "aula-cloud-core";

/** The commit card of the view: the card that has Publish. */
export type CommitCard = Extract<Card, { kind: "commit" }>;

/** The elements of one card that its actions read and update. */
export interface CardView {
  readonly root: HTMLElement;
  readonly line: HTMLElement;
  readonly result: HTMLElement;
  /** The Publish button of a commit card, or null for another card. */
  publish: HTMLButtonElement | null | undefined;
  /** The link that Open opens; a publish changes it to the published link. */
  link: string;
}

/** What a card's buttons do: Open, and Publish for a commit card. */
export interface CardActions {
  open(link: string): void;
  publish: ((card: CommitCard, view: CardView) => void) | null | undefined;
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

/** The line under the title of a card: its repository, branches and commit, or published. */
function lineOf(card: Card): string {
  if (card.kind === "main") return `${card.repository} · published`;
  return [card.repository, ...card.branches].join(" · ") + ` @${card.commit.slice(0, 7)} · not published`;
}

/** The article of one card, with its buttons and its result line. */
export function cardView(card: Card, actions: CardActions): CardView {
  const root = element("article", "card", "");
  root.append(element("h2", "title", card.video));
  const line = element("p", "line", lineOf(card));
  root.append(line);
  if (card.kind === "commit" && card.behind != null && card.behind !== "") {
    root.append(element("p", "behind", card.behind));
  }
  const result = element("p", "result", "");
  result.setAttribute("role", "status");
  const buttons = element("div", "actions", "");
  const view: CardView = { root, line, result, publish: null, link: card.link };
  const open = element("button", "primary", "Open the video");
  open.type = "button";
  open.addEventListener("click", () => actions.open(view.link));
  buttons.append(open);
  if (card.kind === "commit") {
    const publish = element("button", "secondary", "Publish");
    publish.type = "button";
    publish.addEventListener("click", () => actions.publish?.(card, view));
    buttons.append(publish);
    view.publish = publish;
  }
  root.append(buttons, result);
  return view;
}
