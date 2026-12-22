// The transcript: the text of each chapter in blocks. A block has its time, and a click on the time
// plays from there. The block and the word that the voice says now are marked.
import { Fragment, type Ref } from "react";

import { clock } from "../../../../aula-player/src/timeline.ts";
import { fill } from "../../../../aula-player/src/ui-catalog/index.ts";
import { isMain, type MockVideo, STRINGS } from "./data.ts";
import { CUES, PARAGRAPHS } from "./text.ts";

/** The block and the word of the picture of the video. */
export const NOW = { cue: 6, word: 2 };
/** The chapter that has its times. */
const TIMED = 3;

interface Block {
  /** The time, or null in a chapter that the player did not draw yet. */
  readonly at: string | null | undefined;
  readonly text: string;
}

const blocksOf = (video: MockVideo, chapter: number): readonly Block[] => {
  if (!isMain(video)) return [{ at: clock(video.chapters[chapter]?.start ?? 0), text: video.description }];
  if (chapter === TIMED) return CUES.map(([at, text]) => ({ at, text }));
  return (PARAGRAPHS[chapter - 1] ?? []).map((text) => ({ at: null, text }));
};

function Words({ text, current }: { readonly text: string; readonly current: number }) {
  return text.split(" ").map((word, at) => (
    <Fragment key={at}>
      {at > 0 && " "}
      {at === current ? <mark className="rounded-[3px] bg-kumo-brand text-kumo-base">{word}</mark> : word}
    </Fragment>
  ));
}

export function Transcript({
  video,
  current,
  currentRef,
  onPlay,
}: {
  readonly video: MockVideo;
  /** The block that the voice says now, in the chapter with the times. */
  readonly current: number;
  readonly currentRef: Ref<HTMLParagraphElement>;
  readonly onPlay: (chapter: number, block: number) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      {video.chapters.slice(1).map((chapter, index) => {
        const number = index + 1;
        return (
          <section key={chapter.title} className="flex flex-col gap-1">
            <h2 className="m-0 px-2 pb-1 text-[14px] leading-5 font-semibold">{chapter.title}</h2>
            {blocksOf(video, number).map(({ at, text }, block) => {
              const here = isMain(video) && number === TIMED && block === current;
              return (
                <p
                  key={text}
                  {...(here ? { ref: currentRef, "aria-current": "true" as const } : {})}
                  className={`m-0 grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 rounded-md px-2 py-1 leading-[22px] ${
                    here ? "bg-kumo-tint" : ""
                  } ${at == null ? "text-kumo-subtle" : ""}`}
                >
                  {at != null && (
                    <button
                      type="button"
                      aria-label={fill(STRINGS.side.playFrom, { clock: at })}
                      onClick={() => onPlay(number, block)}
                      className="cursor-pointer self-start border-0 bg-transparent p-0 text-left text-[13px] leading-[22px] text-kumo-subtle tabular-nums hover:text-kumo-default hover:underline"
                    >
                      {at}
                    </button>
                  )}
                  <span className="col-start-2">
                    <Words text={text} current={here ? NOW.word : -1} />
                  </span>
                </p>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
