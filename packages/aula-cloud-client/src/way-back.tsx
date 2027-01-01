// The way from an issue or a comment below a video to its paragraph in the video, and back.
import { Button } from "@cloudflare/kumo";
import { type MouseEvent, useState } from "react";

import { placeOf, startOf } from "./clock.ts";
import type { GoToSentence } from "./feedback-place.tsx";
import type { VideoProps, VideoParagraph } from "./generated/contract.ts";
import { goTo, playerFrame } from "./player-messages.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** Puts the focus on an element that the page just made. */
const focusNow = (element: HTMLElement | null | undefined): void => element?.focus({ preventScroll: true });

/** What a list below a video has. */
type Row = "issue" | "comment";

/** The way from a row to its paragraph in the video, and back. When the top of the video is not in the window,
 * `go` moves the page there too. `button` then goes back to the same place in the list: it is in the first line
 * below the video. */
export function useWayBack({ video }: CloudStrings) {
  /** Where the page was before it moved to the video, the button of the paragraph, and what its row is. */
  const [left, setLeft] = useState<
    { readonly top: number; readonly button: HTMLElement; readonly row: Row } | null | undefined
  >(null);
  const go = (
    { currentTarget: button }: MouseEvent<HTMLElement>,
    { chapterNumber, number }: VideoParagraph,
    row: Row,
  ): void => {
    const document = button.ownerDocument;
    goTo(document, { chapterNumber, number });
    const [frame, window] = [playerFrame(document), document.defaultView];
    if (frame == null || window == null || frame.getBoundingClientRect().top >= 0) return;
    setLeft({ top: window.scrollY, button, row });
    frame.scrollIntoView();
  };
  const back = (): void => {
    if (left == null) return;
    left.button.ownerDocument.defaultView?.scrollTo({ top: left.top });
    left.button.focus({ preventScroll: true });
    setLeft(null);
  };
  return {
    go,
    forget: (): void => setLeft(null),
    button:
      left == null ? null : (
        <Button ref={focusNow} variant="secondary" size="sm" onClick={back}>
          {left.row === "issue" ? video.backToIssue : video.backToComment}
        </Button>
      ),
  };
}

/** The video above a list. */
export interface BelowVideo extends Pick<VideoProps, "paragraphs"> {
  /** The voice of the times. Null: the page does not know them. */
  readonly narrator: string | null | undefined;
  readonly way: ReturnType<typeof useWayBack>;
  /** What the list has. */
  readonly row: Row;
}

/** The button of a row that moves the video to the sentence at `place`. Null: the video does not have it. */
export function goToOf(
  strings: CloudStrings,
  place: Pick<VideoParagraph, "chapter" | "number"> | null | undefined,
  { paragraphs, narrator, way, row }: BelowVideo,
): GoToSentence | null | undefined {
  const paragraph = paragraphs.find((one) => one.chapter === place?.chapter && one.number === place.number);
  if (paragraph == null) return null;
  return {
    time: startOf(paragraph, narrator),
    place: placeOf(strings, paragraph, narrator),
    onClick: (event) => way.go(event, paragraph, row),
  };
}
