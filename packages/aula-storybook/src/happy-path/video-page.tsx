// The page of the video of the happy path in Storybook. The frame of the video is the story Playing of the
// player.
import { screen, userEvent } from "storybook/test";

import type { VideoProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Video } from "../../../aula-cloud-client/src/pages.tsx";
import { playerFrame } from "../../../aula-cloud-client/src/player-messages.ts";
import { type PlayerMessage } from "aula-engine/contract";
import { PageStory, storyCapabilities } from "../cloud/inertia.tsx";
import { type Mode, storyUrl } from "./overview.tsx";
import { NARRATOR, PARAGRAPHS } from "./paragraphs.ts";

/** The page with the props `of`, which get the page of the player. */
export function VideoPage({
  of,
  mode,
  post,
  url,
}: {
  readonly of: (frame: string) => VideoProps;
  readonly mode: Mode;
  readonly post?: typeof storyCapabilities.inertia.post | null | undefined;
  /** The URL of the page: it has the text of the search of the issues. */
  readonly url?: string | null | undefined;
}) {
  const props = of(storyUrl("Player happy path", "Playing", mode));
  return (
    <PageStory
      component={Video}
      name="Video"
      props={{ ...props, capabilities: storyCapabilities }}
      url={url}
      post={post}
    />
  );
}

/** The second of the story Playing. */
export const PLAYING = 225;
/** The press of the write button of the player at `second`. */
export function pressedAt(second: number): PlayerMessage {
  const at = PARAGRAPHS.findLast(({ starts }) => (starts[NARRATOR] ?? 0) <= second);
  if (at == null) throw new Error("the video has no paragraph");
  return {
    type: "aula-write",
    at: { chapterNumber: at.chapterNumber, number: at.number },
  };
}

/** Opens the dialog of the write button: the page gets the message that the player sends. */
export async function openWriting(page: HTMLElement): Promise<HTMLElement> {
  const frame = playerFrame(page.ownerDocument);
  if (frame == null) throw new Error("the page has no player");
  window.dispatchEvent(
    new MessageEvent("message", {
      data: pressedAt(PLAYING),
      source: frame.contentWindow,
      origin: new URL(frame.src).origin,
    }),
  );
  return screen.findByRole("dialog");
}

/** Presses the button **The next sentence** of the dialog `times` times. */
export async function nextParagraph(times: number): Promise<void> {
  for (let at = 0; at < times; at += 1)
    await userEvent.click(await screen.findByRole("button", { name: "The next sentence" }));
}
