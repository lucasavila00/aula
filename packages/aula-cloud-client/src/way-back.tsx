// The way from a comment below a video to its sentence in the video, and back.
import { Button } from "@cloudflare/kumo";
import { type MouseEvent, useState } from "react";

import { placeOf } from "./clock.ts";
import type { VideoProps, VideoSentence } from "./generated/contract.ts";
import { goTo, playerFrame } from "./player-messages.ts";
import { LINK } from "./videos.tsx";

/** Puts the focus on an element that the page just made. */
const focusNow = (element: HTMLElement | null | undefined): void => element?.focus({ preventScroll: true });

/** The way from a comment to its sentence in the video, and back. When the top of the video is not in the window,
 * `go` moves the page there too. `button` then goes back to the same place in the list: it is in the first line
 * below the video. */
export function useWayBack() {
  /** Where the page was before it moved to the video, and the button of the sentence. */
  const [left, setLeft] = useState<{ readonly top: number; readonly button: HTMLElement } | null | undefined>(null);
  const go = ({ currentTarget: button }: MouseEvent<HTMLElement>, { chapterNumber, number }: VideoSentence): void => {
    const document = button.ownerDocument;
    goTo(document, { chapterNumber, number });
    const [frame, window] = [playerFrame(document), document.defaultView];
    if (frame == null || window == null || frame.getBoundingClientRect().top >= 0) return;
    setLeft({ top: window.scrollY, button });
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
          Back to the comment
        </Button>
      ),
  };
}

/** The video above a list of comments. */
export interface BelowVideo extends Pick<VideoProps, "sentences" | "link"> {
  /** The voice of the times. Null: the page does not know them. */
  readonly narrator: string | null | undefined;
  readonly way: ReturnType<typeof useWayBack>;
}

/** The button of a comment that moves the video to the sentence at `place`. None when the video does not have it. */
export function GoTo({
  place,
  video: { sentences, narrator, way },
}: {
  readonly place: Pick<VideoSentence, "chapter" | "number"> | null | undefined;
  readonly video: BelowVideo;
}) {
  const sentence = sentences.find((one) => one.chapter === place?.chapter && one.number === place.number);
  if (sentence == null) return null;
  return (
    <button
      type="button"
      className={`cursor-pointer self-start border-0 bg-transparent p-0 text-sm pointer-coarse:min-h-10 ${LINK}`}
      onClick={(event) => way.go(event, sentence)}
    >
      Go to {placeOf(sentence, narrator)}
    </button>
  );
}
