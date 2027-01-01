// The card of one video in a chat (chat-host.ts), with answers of the test: card.spec.ts and cloud-app.spec.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";
import type { ChatCard, Watched } from "aula-cloud-client/contract";

import { CLIENT } from "./app-server.ts";
import { showInChat } from "./chat-host.ts";
import { playerPagePath, VIDEO, videoPicture, videoStart } from "./hosted-media.ts";
import { HOSTED_SITE } from "./sites.ts";

export const { card: publishedCard, cardDraft: draftCard }: { card: ChatCard; cardDraft: ChatCard } = await import(
  import.meta.resolve("aula-storybook/happy-path/cards")
);

/** A chat with the card `shown` (by default that of a published video): `watch` answers each call of the tool. With `holdsMessages`, the chat answers a
 * message only at `takeMessage`. */
export async function openChat(
  page: Page,
  media: string,
  watch: () => Watched | object | Promise<object>,
  holdsMessages?: boolean | null | undefined,
  shown?: ChatCard | null | undefined,
) {
  let watches = 0;
  const { view, ...chat } = await showInChat(page, {
    html: readFileSync(join(CLIENT, "card.html"), "utf8"),
    input: {},
    result: { content: [], structuredContent: { cards: [shown ?? publishedCard] } },
    app: new URL(media).origin,
    holdsMessages,
    call: async () => {
      watches += 1;
      return { content: [], structuredContent: await watch() };
    },
  });
  return { card: view, watches: () => watches, ...chat };
}

/** What `watch` answers for the video of the site at `media`. */
export const watched = (media: string): Watched => ({
  state: "ready",
  player: `${media}${playerPagePath("lite", HOSTED_SITE)}`,
  start: videoStart(media, VIDEO),
  still: `${videoStart(media, VIDEO).files}${videoPicture()}`,
  paragraphs: [],
});
