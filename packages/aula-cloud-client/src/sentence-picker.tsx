// The sentence of a new issue or of a new comment, in its dialog. The arrows select another sentence, and move the video to
// it: the person sees the picture that the text is about.
import { Button } from "@cloudflare/kumo";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import type { MouseEvent } from "react";

import { chapterName, placeOf } from "./clock.ts";
import type { VideoParagraph } from "./generated/contract.ts";
import { goTo } from "./player-messages.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function SentencePicker({
  strings,
  paragraphs,
  narrator,
  at,
  onAt,
}: {
  readonly strings: CloudStrings;
  /** The paragraphs of the video. */
  readonly paragraphs: readonly VideoParagraph[];
  /** The voice of the time. Null: the page does not know the time, and shows the chapter. */
  readonly narrator: string | null | undefined;
  /** The index of the selected paragraph in `paragraphs`. */
  readonly at: number;
  readonly onAt: (at: number) => void;
}) {
  const paragraph = paragraphs[at];
  if (paragraph == null) return null;
  const move = (next: number) => (event: MouseEvent) => {
    const to = paragraphs[next];
    if (to == null) return;
    onAt(next);
    goTo(event.currentTarget.ownerDocument, { chapterNumber: to.chapterNumber, number: to.number });
  };
  return (
    <div role="group" aria-label={strings.video.sentence} className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <Button
          shape="square"
          variant="secondary"
          aria-label={strings.video.sentenceBefore}
          disabled={at === 0}
          onClick={move(at - 1)}
          icon={<CaretLeftIcon aria-hidden="true" size={16} />}
        />
        <span className="tabular-nums">{placeOf(strings, paragraph, narrator)}</span>
        <Button
          shape="square"
          variant="secondary"
          aria-label={strings.video.sentenceAfter}
          disabled={at === paragraphs.length - 1}
          onClick={move(at + 1)}
          icon={<CaretRightIcon aria-hidden="true" size={16} />}
        />
        <span className="min-w-0 text-kumo-subtle wrap-anywhere">
          {`${chapterName(strings, paragraph.chapterNumber)} · ${paragraph.title}`}
        </span>
      </div>
      <p aria-live="polite" className="m-0 max-h-22 overflow-y-auto rounded-lg bg-page-canvas px-3 py-2 wrap-anywhere">
        “{paragraph.text}”
      </p>
    </div>
  );
}
