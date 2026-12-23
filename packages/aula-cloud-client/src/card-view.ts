// The DOM of the MCP card view (aula-cloud-client/src/card.ts) and of the Storybook card stories:
// one card per video, with its title, project and draft (or published), the warning of an older
// aula, the player box (Play, then Loading… while its build runs, Error when it failed, or the
// player in a nested frame, 16:9) and its link Open in the app. The view has the actions that a
// host gives it; it does no JSON-RPC itself.
import { iconHtml } from "aula-ui/icon";

import type { Card } from "./generated/contract.ts";

/** The state of a cloud video in the player box of a card: the build still runs, or it failed. */
type CardVideoState = "loading" | "error";

/** What a card does: open its link, and give the frame of its player. */
export interface CardActions {
  open(link: string): void;
  /** Calls `then` one time, when the player in `frame` says that a file did not load. */
  missing(frame: HTMLIFrameElement, then: () => void): void;
  /** The URL of the player page of the video of `link`, its build state, or why it does not play. */
  play(
    link: string,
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

/** The line under the title of a card: its project, then its version and its drafts, or published. */
function lineOf(card: Card): string {
  if (card.kind === "main") return `${card.repositoryName} · published`;
  const states = card.drafts.map((name) => `draft ${name}`);
  if (card.version != null) states.unshift(`version ${String(card.version)}`);
  return `${card.repositoryName} · ${states.length === 0 ? "not published" : states.join(" · ")}`;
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

/** The error of a player that has a missing file again. The link of the card is under it. */
const FILE_MISSING = "A file of the video did not load. Open the video in the app.";

/** The text of a build state in the player box. */
const stateText = (state: CardVideoState): string => (state === "loading" ? "Loading…" : "Error");

/** The box of the player: Play, then the player in a frame of scripts only (never
 * `allow-same-origin`: the video's code runs in an opaque origin), Loading… or Error while the
 * build of the link runs or failed, or the refusal of the video. When the player has a missing file,
 * the box makes the player again, one time for each click on Play (ADR 43). */
function playerBox(link: string, actions: CardActions): HTMLElement {
  const box = element(
    "div",
    "player mb-[10px] flex aspect-video w-full items-center justify-center overflow-hidden rounded-[var(--border-radius-md,8px)] bg-black",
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
    box.replaceWith(element("p", `${CARD_RESULT} ${CARD_REFUSED} mt-0 mb-[10px]`, message));
  };
  play.addEventListener("click", () => {
    play.disabled = true;
    let again = true;
    const attempt = (): void => {
      void actions.play(link).then((answer) => {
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
            showError(FILE_MISSING);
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

/** The article of one card, with its player, its link and its warning of an older aula. */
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
    "Open in the app",
  );
  link.href = card.link;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    actions.open(card.link);
  });
  root.append(playerBox(card.link, actions), link);
  return root;
}
