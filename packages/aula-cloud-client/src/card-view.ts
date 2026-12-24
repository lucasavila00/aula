// The DOM of the MCP card view (aula-cloud-client/src/card.ts) and of the Storybook card stories:
// one card per video, with the player box (Play, then Loading… while its build runs, Error when it
// failed, or the player in a nested frame, 16:9, as wide as the card), and one row below it: its
// title, its draft (or published), and its button: Review and publish for an open draft, else Full
// player. The video is the purpose of the card: the row is thin at each width, and nothing else takes
// space. The view has the actions that a host gives it; it does no JSON-RPC itself.
import { iconHtml } from "aula-ui/icon";

import type { Card } from "./generated/contract.ts";

/** The state of a cloud video in the player box of a card: the build still runs, or it failed. */
type CardVideoState = "loading" | "error";

/** What a card does: open the link of its button, and give the frame of its player. */
export interface CardActions {
  open(link: string): void;
  /** Calls `then` one time, when the player in `frame` says that a file did not load. */
  missing(frame: HTMLIFrameElement, then: () => void): void;
  /** The URL of the player page of the video of `card`, its build state, or why it does not play. */
  play(
    card: Card,
  ): Promise<{ readonly frame: string } | { readonly state: CardVideoState } | { readonly refused: string }>;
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

/** What the video of a card is: published, or its draft. */
function whatOf(card: Card): string {
  if (card.kind === "main") return "Published";
  const { draft, version } = card;
  if (draft?.state === "open") return `Draft: ${draft.name}`;
  if (draft?.state === "closed") return `Closed draft: ${draft.name}`;
  if (version == null) return "Not published";
  const published = `Published as version ${String(version)}`;
  return draft == null ? published : `${published}: ${draft.name}`;
}

/** The text of the button of a card: the reason to open the web app. */
export const buttonOf = (card: Card): string =>
  card.kind === "commit" && card.draft?.state === "open" ? "Review and publish" : "Full player";

/** The classes of the root of the card view: the host's style variables, with a fallback for
 * each. It applies only to the card, not to the rest of the page that shows it. */
export const CARD_CLASS =
  "aula-card flex flex-col gap-1 bg-transparent [color-scheme:light_dark] [font-family:var(--font-sans,system-ui,sans-serif)] [font-size:var(--font-text-sm-size,14px)] [line-height:var(--font-text-sm-line-height,1.4)] text-[color:var(--color-text-primary,CanvasText)]";
/** The classes of the box of one card. */
const CARD_BOX =
  "card rounded-[var(--border-radius-lg,10px)] border-solid border-[color:var(--color-border-primary,color-mix(in_srgb,CanvasText_20%,transparent))] [border-width:var(--border-width-regular,1px)] bg-[color:var(--color-background-primary,Canvas)] @container overflow-hidden";
/** The classes of the text lines of a card. */
export const CARD_RESULT =
  "result mx-0 mb-0 whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-secondary,inherit)] empty:hidden";
/** The classes of a refused answer of the tool. */
export const CARD_REFUSED = "refused text-[color:var(--color-text-danger,#c62828)]";

/** The text of a build state in the player box. */
const stateText = (state: CardVideoState): string => (state === "loading" ? "Loading…" : "Error");

/** The box of the player: Play, then the player in a frame of scripts only (never
 * `allow-same-origin`: the video's code runs in an opaque origin), Loading… or Error while the
 * build of the link runs or failed, or the refusal of the video. When the player has a missing file,
 * the box makes the player again, one time for each click on Play (ADR 43). */
function playerBox(card: Card, actions: CardActions): HTMLElement {
  const box = element(
    "div",
    "player flex aspect-video w-full items-center justify-center overflow-hidden bg-black",
    "",
  );
  const showState = (state: CardVideoState): void => {
    const status = element("p", "status m-0 text-[14px] leading-5 text-white/70", stateText(state));
    status.dataset["state"] = state;
    box.replaceChildren(status);
  };
  const play = element(
    "button",
    "play flex cursor-pointer items-center gap-2 rounded-full border-0 bg-white px-5 py-2 [font:inherit] [font-weight:var(--font-semibold,600)] text-black disabled:cursor-default disabled:opacity-60",
    "Play",
  );
  play.insertAdjacentHTML("afterbegin", iconHtml("play", "size-4 fill-current"));
  play.type = "button";
  const showError = (message: string): void => {
    box.replaceChildren(
      element(
        "p",
        "refused m-0 max-h-full overflow-auto px-4 py-2 text-center whitespace-pre-wrap wrap-anywhere text-white",
        message,
      ),
    );
  };
  play.addEventListener("click", () => {
    play.disabled = true;
    let again = true;
    const attempt = (): void => {
      void actions.play(card).then((answer) => {
        if ("refused" in answer) {
          showError(answer.refused);
          return;
        }
        if ("state" in answer) {
          showState(answer.state);
          // A build of the link ends in about a minute: ask again until it turns into the video or
          // an error. The card stops when the host removes it.
          if (answer.state === "loading" && box.isConnected) window.setTimeout(attempt, 2000);
          return;
        }
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.className = "block h-full w-full border-0";
        frame.title = "The video";
        frame.src = answer.frame;
        actions.missing(frame, () => {
          if (!again) {
            showError(`A file of the video did not load. Press ${buttonOf(card)}.`);
            return;
          }
          again = false;
          attempt();
        });
        box.replaceChildren(frame);
      });
    };
    attempt();
  });
  box.append(play);
  return box;
}

/** The row below the player: the title and the draft in one line of text, and the button. The text
 * is cut with "…", and all of it, with the project, is in the `title` attribute. The title
 * leaves 9rem for the draft: that shows that it is a draft, and the start of its name. In a narrow
 * card, the button of an open draft is "Review". */
function rowOf(card: Card, actions: CardActions): HTMLElement {
  const what = whatOf(card);
  const text = element("div", "flex min-w-0 flex-1", "");
  text.title = `${card.title} · ${what} · ${card.projectName}`;
  const draft = card.kind === "commit" && card.draft != null;
  text.append(
    element(
      "h2",
      `title m-0 truncate [font-size:inherit] [font-weight:var(--font-weight-semibold,600)] ${draft ? "max-w-[calc(100%-9rem)] flex-none" : "min-w-0"}`,
      card.title,
    ),
    element(
      "p",
      `line m-0 truncate text-[color:var(--color-text-secondary,color-mix(in_srgb,CanvasText_65%,transparent))] before:whitespace-pre before:content-['_·_'] ${draft ? "min-w-0 flex-1" : "flex-none"}`,
      what,
    ),
  );
  const name = buttonOf(card);
  const button = element(
    "a",
    "button flex h-full flex-none items-center gap-1 rounded-br-[var(--border-radius-lg,10px)] px-2.5 whitespace-nowrap text-inherit no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current",
    "",
  );
  if (name === "Review and publish") {
    button.append(element("span", "@min-[400px]:hidden", "Review"), element("span", "@max-[400px]:hidden", name));
  } else button.append(name);
  button.ariaLabel = name;
  button.insertAdjacentHTML("beforeend", iconHtml("arrow-up-right", "size-3.5"));
  button.href = card.page;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    actions.open(card.page);
  });
  const row = element("div", "row flex h-8 items-center pl-2.5", "");
  row.append(text, button);
  return row;
}

/** The article of one card: its player, then its row. */
export function cardView(card: Card, actions: CardActions): HTMLElement {
  const root = element("article", CARD_BOX, "");
  root.append(playerBox(card, actions), rowOf(card, actions));
  return root;
}
