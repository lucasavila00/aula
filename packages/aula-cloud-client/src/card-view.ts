// The DOM of the MCP card view (aula-cloud-client/src/card.ts) and of the Storybook card stories:
// one card per video, with the player box (Loading… until the player comes, a line when the video is not ready, or the player in a nested frame, 16:9, as wide as the card), and one row below it: its
// title, its draft (or published), and its button: Review and publish for an open draft, else Full
// player. The video is the purpose of the card: the row is thin at each width, and nothing else takes
// space. When the person presses the write button of the player, a text box of the same height is in the place of
// the row, until they send the text to the chat or cancel. The view has the actions that a host gives it; it does no JSON-RPC itself.
import type { PlayerMessage, Paragraph } from "aula-contract";
import { iconHtml } from "aula-ui/icon-html";

import { placeOf, startOf } from "./clock.ts";
import type { Card, VideoParagraph } from "./generated/contract.ts";
import { NOT_STARTED, notStarted, START_MS } from "./not-started.ts";
import type { Timer } from "./timer.ts";

/** The state of a video that is not ready: the server prepares it, or it could not. */
type CardVideoState = "loading" | "error";

/** The HTML of the player page of a video, and the paragraphs of the video. */
interface CardPlayer {
  readonly html: string;
  readonly paragraphs: readonly VideoParagraph[];
}

/** What `watch` gives for a card: its player, the state of its video, or why it does not play. */
export type CardPlay = CardPlayer | { readonly state: CardVideoState } | { readonly refused: string };

/** What a card does: open the link of its button, give the frame of its player, and speak to the chat. */
export interface CardActions {
  open(link: string): void;
  /** Calls `heard` with each message of the player in `frame`. */
  listen(frame: HTMLIFrameElement, heard: (message: PlayerMessage) => void): void;
  /** Sends `text` to the chat as a message of the person. False: the chat did not take it. */
  say(text: string): Promise<boolean>;
  /** Tells the agent the place where a video paused, with no message in the chat. */
  tell(place: string): void;
  /** What plays the video of `card`. */
  play(card: Card): Promise<CardPlay>;
  readonly after: Timer;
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
  if (draft != null && draft.state !== "published") {
    const { name, revision, newest, ready } = draft;
    const number =
      revision === newest
        ? `Revision ${String(revision)}, the newest`
        : `Revision ${String(revision)} of ${String(newest)}`;
    // A narrow card cuts the end of the text: the number is first.
    const parts = [number, `${draft.state === "open" ? "Draft" : "Closed draft"}: ${name}`];
    if (ready != null) parts.push(`Revision ${String(ready)} is ready`);
    return parts.join(" · ");
  }
  if (version == null) return "Not published";
  const published = `Published as version ${String(version)}`;
  return draft == null ? published : `${published}: ${draft.name}`;
}

const isOpenDraft = (card: Card): boolean => card.kind === "commit" && card.draft?.state === "open";

/** The text of the button of a card: the reason to open the web app. */
const buttonOf = (card: Card): string => (isOpenDraft(card) ? "Review and publish" : "Full player");

/** What the button of a card opens, for the texts in the card. In a narrow card the button has a shorter text, so a text
 * does not have the name of the button. */
export const openedBy = (card: Card): string => (isOpenDraft(card) ? "the draft" : "the full player");

/** A paragraph of the video, and the voice that the player has. Null: the card does not know its times. */
interface Heard {
  readonly paragraph: VideoParagraph;
  readonly narrator: string | null | undefined;
}

/** The time of a paragraph and its voice, for the agent (ADR 57). With no time, the title of the chapter. */
function timeOf({ paragraph, narrator }: Heard): string {
  const time = startOf(paragraph, narrator);
  return time == null ? `in the chapter "${paragraph.title}"` : `at ${time} with the voice ${String(narrator)}`;
}

/** What the person writes in the card: an issue on a published video, or a comment on a draft. */
const writingOf = (card: Card): "issue" | "comment" =>
  card.kind === "commit" && card.draft != null ? "comment" : "issue";

/** The message of the person that asks the agent to write `text`: an issue, or a comment on a draft. */
function writingMessage(card: Card, heard: Heard, text: string): string {
  const what = card.kind === "commit" && card.draft != null ? `comment on the draft "${card.draft.name}"` : "issue";
  const place = `"${card.title}", ${timeOf(heard)} ("${heard.paragraph.text}")`;
  return `Write this ${what} on ${place}:\n\n${text}\n\n${card.link}`;
}

/** The line that tells the agent where the video of `card` paused. */
function pauseLine(card: Card, heard: Heard): string {
  const draft = card.kind === "commit" && card.draft != null ? ` (draft "${card.draft.name}")` : "";
  return `paused "${card.title}"${draft} ${timeOf(heard)}: "${heard.paragraph.text}" ${card.link}`;
}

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
export const CARD_REFUSED = "refused text-[color:var(--color-text-danger,light-dark(#c62828,#ff8a80))]";

/** The text of a state in the player box. */
const stateText = (card: Card, state: CardVideoState): string =>
  state === "loading"
    ? "The video is being prepared. It shows here when it is ready."
    : `The video could not be prepared. Open ${openedBy(card)} to see what you can do.`;

/** How long the box says Loading… before it says that the chat can ask the person. */
const ASKS_MS = 3000;

/** The time from the answer that a build runs to the next question. */
const BUILDS_MS = 5000;

/** Calls `run` now, or when the person sees the page again. */
function whenVisible(run: () => void): void {
  if (document.hidden) document.addEventListener("visibilitychange", run, { once: true });
  else run();
}

/** The box of the player: it asks for the player when the card opens. It has the player in a frame of scripts only (never
 * `allow-same-origin`: the video's code runs in an opaque origin), a line while the video is not ready,
 * or the refusal of the video. A chat can ask the person before it lets the card
 * call the tool: when no answer comes, the box says so. When the player does not start, an error covers its frame until it does. When the player has a missing file,
 * the box makes the player again, one time for each card that opens (ADR 43). `write` gets each press of the
 * write button. The frame runs the code of the video: its messages have the numbers of a paragraph, and the
 * words come from the server. */
function playerBox(card: Card, actions: CardActions, write: (heard: Heard) => void): HTMLElement {
  const box = element(
    "div",
    "player relative flex aspect-video w-full items-center justify-center overflow-hidden bg-black",
    "",
  );
  const showStatus = (state: CardVideoState | "waiting", words: string): void => {
    const status = element("p", "status m-0 px-4 text-center text-[14px] leading-5 text-white/70", words);
    status.dataset["state"] = state;
    box.replaceChildren(status);
  };
  const showError = (message: string): void => {
    box.replaceChildren(
      element(
        "p",
        "refused m-0 max-h-full overflow-auto px-4 py-2 text-center whitespace-pre-wrap wrap-anywhere text-white",
        message,
      ),
    );
  };
  showStatus("loading", "Loading…");
  const answered = actions.after(ASKS_MS, () => {
    showStatus(
      "waiting",
      `The video is not here yet. If the chat asks you, allow the card to load it, or open ${openedBy(card)}.`,
    );
  });
  let again = true;
  const attempt = (): void => {
    void actions.play(card).then((answer) => {
      answered();
      if ("refused" in answer) {
        showError(answer.refused);
        return;
      }
      if ("state" in answer) {
        showStatus(answer.state, stateText(card, answer.state));
        // A build of the link ends in about a minute: ask again until it turns into the video or
        // an error, or until a refusal. The card stops when the host removes it.
        if (answer.state === "loading" && box.isConnected) actions.after(BUILDS_MS, () => whenVisible(attempt));
        return;
      }
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.className = "block h-full w-full border-0";
      frame.title = "The video";
      frame.srcdoc = answer.html;
      const paragraphAt = ({ chapterNumber, number }: Paragraph): VideoParagraph | null | undefined =>
        answer.paragraphs.find((one) => one.chapterNumber === chapterNumber && one.number === number);
      const late = element("p", NOT_STARTED, notStarted(`Open ${openedBy(card)}.`));
      late.role = "alert";
      const started = actions.after(START_MS, () => {
        box.append(late);
      });
      let missing = false;
      let narrator: string | null | undefined = null;
      actions.listen(frame, (message) => {
        if (message.type === "aula-started") {
          started();
          late.remove();
          return;
        }
        if (message.type === "aula-file-missing") {
          if (missing) return;
          missing = true;
          if (again) attempt();
          else showError(`A file of the video did not load. Open ${openedBy(card)}.`);
          again = false;
          return;
        }
        if (message.type === "aula-narrator") {
          narrator = message.narrator;
          return;
        }
        if (message.type === "aula-open") {
          actions.open(card.page);
          return;
        }
        // Only the full player says its view and opens another video.
        if (message.type === "aula-view" || message.type === "aula-video") return;
        const paragraph = paragraphAt(message.at);
        if (paragraph == null) return;
        if (message.type === "aula-paused") actions.tell(pauseLine(card, { paragraph, narrator }));
        else write({ paragraph, narrator });
      });
      box.replaceChildren(frame);
    });
  };
  attempt();
  return box;
}

/** How long the row says that the chat has the text. */
const SENT_MS = 4000;

/** The row below the player: the title and the draft in one line of text, and the button. The text
 * is cut with "…", and all of it, with the project, is in the `title` attribute. The title
 * leaves 9rem for the draft: that shows that it is a draft, and the start of its name. In a narrow
 * card, the button of an open draft is "Review". `sent` says for a moment, in the place of the text, that the chat has
 * the text. */
function rowOf(card: Card, actions: CardActions): { readonly root: HTMLElement; readonly sent: () => void } {
  const what = whatOf(card);
  const text = element("div", "flex min-w-0 flex-1 [&[hidden]]:hidden", "");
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
  const status = element("p", "sent m-0 flex min-w-0 flex-1 items-center gap-1.5 empty:hidden", "");
  status.role = "status";
  const row = element("div", "row flex h-8 items-center pl-2.5", "");
  row.append(text, status, button);
  let ended: (() => void) | null | undefined = null;
  return {
    root: row,
    sent: () => {
      ended?.();
      text.hidden = true;
      status.textContent = "Sent to the chat";
      status.insertAdjacentHTML("afterbegin", iconHtml("check", "size-4"));
      ended = actions.after(SENT_MS, () => {
        status.replaceChildren();
        text.hidden = false;
      });
    },
  };
}

/** The classes of a button of the text box. */
const FORM_BUTTON =
  "flex h-6.5 flex-none cursor-pointer items-center justify-center rounded-[var(--border-radius-md,8px)] border-solid bg-transparent [border-width:var(--border-width-regular,1px)] [font:inherit] whitespace-nowrap text-inherit focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-current disabled:cursor-default disabled:opacity-50";

/** The text box of an issue or of a comment, in the place of the row and as high as it: the time in the video or the chapter, the text, Cancel and
 * Send. The text box grows with the text, to five lines. A press on the time shows the paragraph above.
 * `close` puts the row back. `move` gives the text box another place, and keeps its text. */
function writingBox(
  card: Card,
  actions: CardActions,
  close: (sent: boolean) => void,
): { readonly root: HTMLElement; readonly move: (heard: Heard) => void } {
  let place: Heard | null | undefined = null;
  const root = element("div", "writing flex flex-col", "");
  const words = element(
    "p",
    "place m-0 px-2.5 pt-1.5 pb-0.5 wrap-anywhere text-[color:var(--color-text-secondary,color-mix(in_srgb,CanvasText_65%,transparent))]",
    "",
  );
  words.hidden = true;
  const time = element("button", `${FORM_BUTTON} group gap-0.5 border-transparent px-1 tabular-nums`, "");
  time.type = "button";
  time.ariaExpanded = "false";
  time.addEventListener("click", () => {
    words.hidden = !words.hidden;
    time.ariaExpanded = String(!words.hidden);
  });
  const text = element(
    "textarea",
    "m-0 box-border field-sizing-content max-h-[calc(5lh+6px)] min-h-6.5 min-w-0 flex-1 resize-none rounded-[var(--border-radius-md,8px)] border-solid border-[color:var(--color-border-primary,color-mix(in_srgb,CanvasText_20%,transparent))] bg-transparent px-2 py-0.5 [border-width:var(--border-width-regular,1px)] [font:inherit] text-inherit read-only:opacity-50 focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-current",
    "",
  );
  text.rows = 1;
  const writing = writingOf(card);
  const question = "What must change?";
  text.placeholder = writing === "issue" ? question : "Write a comment";
  text.ariaLabel = writing === "issue" ? question : "Comment";
  const refused = element("p", `${CARD_REFUSED} m-0 px-2.5 pt-1.5 pb-0.5`, "");
  refused.role = "alert";
  refused.hidden = true;
  const cancel = element("button", `${FORM_BUTTON} w-6.5 border-transparent p-0`, "");
  cancel.type = "button";
  cancel.ariaLabel = "Cancel";
  cancel.title = "Cancel";
  cancel.insertAdjacentHTML("beforeend", iconHtml("close", "size-4"));
  cancel.addEventListener("click", () => {
    close(false);
  });
  const send = element(
    "button",
    `${FORM_BUTTON} border-[color:var(--color-border-primary,color-mix(in_srgb,CanvasText_20%,transparent))] px-2.5 [font-weight:var(--font-weight-semibold,600)]`,
    "",
  );
  send.append(
    element("span", "@min-[400px]:hidden", "Send"),
    element("span", "@max-[400px]:hidden", "Send to the chat"),
  );
  send.type = "button";
  send.ariaLabel = "Send to the chat";
  send.disabled = true;
  text.addEventListener("input", () => {
    send.disabled = text.value.trim() === "";
  });
  /** The person changes and sends nothing while the chat has the message. Cancel works: a chat can ask the person
   * first, and answer late or never. */
  const wait = (on: boolean): void => {
    text.readOnly = on;
    send.disabled = on;
  };
  // Not a form: the frame of a chat can block forms.
  send.addEventListener("click", () => {
    if (place == null) return;
    wait(true);
    refused.hidden = true;
    void actions.say(writingMessage(card, place, text.value.trim())).then((taken) => {
      // The person pressed Cancel before the answer.
      if (!root.isConnected) return;
      if (taken) {
        close(true);
        return;
      }
      wait(false);
      refused.textContent = `This chat did not take the message. Write the ${writing} in the app.`;
      refused.hidden = false;
    });
  });
  const line = element("div", "flex min-h-8 items-end gap-1 px-1.5 py-[3px]", "");
  line.append(time, text, cancel, send);
  root.append(words, refused, line);
  return {
    root,
    move: (at) => {
      place = at;
      const { paragraph, narrator } = at;
      const clock = placeOf(paragraph, narrator);
      time.textContent = clock;
      time.insertAdjacentHTML("beforeend", iconHtml("caret-down", "size-3 group-aria-expanded:rotate-180"));
      time.ariaLabel = `${clock}, show the sentence`;
      time.title = paragraph.text;
      words.textContent = `“${paragraph.text}”`;
      text.focus();
    },
  };
}

/** The article of one card: its player, then its row, or the text box. */
export function cardView(card: Card, actions: CardActions): HTMLElement {
  const root = element("article", CARD_BOX, "");
  const row = rowOf(card, actions);
  let box: ReturnType<typeof writingBox> | null | undefined = null;
  const write = (at: Heard): void => {
    if (box == null) {
      const opened = writingBox(card, actions, (sent) => {
        opened.root.replaceWith(row.root);
        box = null;
        if (sent) row.sent();
        // The focus goes back to the player: the write button there opened the text box.
        root.querySelector("iframe")?.focus();
      });
      row.root.replaceWith(opened.root);
      box = opened;
    }
    box.move(at);
  };
  root.append(playerBox(card, actions, write), row.root);
  return root;
}
