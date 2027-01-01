// The MCP cards of one call of `show` in Storybook: the card view of aula-cloud-client's card.ts, with the classes
// of the stylesheet of the Storybook. A chat gives the card its width: the viewports "Card in a
// chat" of the toolbar have a card of 320, 480 and 720 px.

import type { ChatCard } from "aula-cloud-client/contract";
import { type CardActions, type CardPlay, CARD_CLASS, cardView } from "aula-cloud-client/card-view";
import { type Timer, timer } from "aula-cloud-client/timer";
import { playerFile } from "../happy-path/data.ts";
import { NARRATOR, PARAGRAPHS } from "../happy-path/paragraphs.ts";
import { VIDEO } from "../happy-path/team.ts";
import { pressedAt } from "../happy-path/video-page.tsx";

/** The style variables that a chat gives the card (`applyContext` of card.ts), from the page tokens:
 * the card then follows the mode of the toolbar. */
const HOST_STYLE =
  "[--color-background-primary:var(--aula-page-bg)] [--color-border-primary:var(--aula-page-line)] [--color-text-danger:#c62828] in-data-[mode=dark]:[--color-text-danger:#ff8a80] [--color-text-link:var(--aula-accent)] [--color-text-primary:var(--aula-page-fg)] [--color-text-secondary:var(--aula-page-fg-2)]";

/** What plays in the card: the picture of the video. The frame of a card has no origin, so its page has the bytes of
 * the picture. */
async function picturePage(): Promise<string> {
  const picture = new Image();
  picture.src = playerFile(`thumbnails/${VIDEO}.png`);
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = picture.naturalWidth;
  canvas.height = picture.naturalHeight;
  canvas.getContext("2d")?.drawImage(picture, 0, 0);
  return `<!doctype html><body style="margin:0"><img alt="" src="${canvas.toDataURL()}" style="display:block;width:100%">`;
}

/** What the chat does with the message of the person. */
const CHAT: Record<"refuses" | "takes" | "waits", CardActions["say"]> = {
  refuses: async () => false,
  takes: async () => true,
  waits: () => new Promise(() => undefined),
};

/** What the card gets for its video. */
const VIDEO_OF: Record<"builds" | "failed" | "notStarted" | "plays" | "refused" | "waits", () => Promise<CardPlay>> = {
  builds: async () => ({ state: "loading" }),
  failed: async () => ({ state: "error" }),
  notStarted: async () => ({ html: "", paragraphs: PARAGRAPHS }),
  plays: async () => ({ html: await picturePage(), paragraphs: PARAGRAPHS }),
  refused: async () => ({
    refused: "The card did not get the video. Open the full player.\nThe person did not allow the tool.",
  }),
  waits: () => new Promise(() => undefined),
};

/** A timer whose time is over at once. */
const over: Timer = (_, run) => {
  queueMicrotask(run);
  return () => undefined;
};

/** The cards. With `second`, a card presses the write button of its player when it opens. */
export function CardFrame({
  cards,
  chat,
  second,
  video,
}: {
  readonly cards: readonly ChatCard[];
  readonly chat?: keyof typeof CHAT | null | undefined;
  /** The second of the video at the press. */
  readonly second?: number | null | undefined;
  readonly video?: keyof typeof VIDEO_OF | null | undefined;
}) {
  // A plain ref callback: React calls it on each render and it paints the cards from nothing.
  const paint = (element: HTMLElement | null | undefined): void => {
    if (element == null) return;
    const actions: CardActions = {
      open: () => undefined,
      listen: (_, heard) => {
        if (video === "notStarted") return;
        heard({ type: "aula-started" });
        heard({ type: "aula-narrator", narrator: NARRATOR });
        if (second != null) heard(pressedAt(second));
      },
      say: CHAT[chat ?? "refuses"],
      tell: () => undefined,
      play: VIDEO_OF[video ?? "plays"],
      after: video === "notStarted" ? over : timer(window),
    };
    element.replaceChildren(...cards.map((card) => cardView(card, actions)));
  };
  return (
    <div className={`max-w-[752px] p-4 ${HOST_STYLE}`}>
      <main className={CARD_CLASS} ref={paint} />
    </div>
  );
}
