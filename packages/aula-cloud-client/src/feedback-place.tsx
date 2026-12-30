// The place of an issue or of a comment in a video: the link that plays it, and the sentence that the video says or said there.
// It is a box of its own, so a person sees that these are not the words of a person. feedback-item.tsx has the row.
import type { Capabilities } from "@beff/diy";
import { Badge, Button } from "@cloudflare/kumo";
import { CaretDownIcon, CaretUpIcon, FilmSlateIcon, GitBranchIcon, PlayIcon, TrashIcon } from "@phosphor-icons/react";
import { clockOf } from "aula-ui/clock";
import { type MouseEvent, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { ChangeBadge, SIDE } from "./changes.tsx";
import type { ChangeSpan } from "./generated/contract.ts";
import { Marked } from "./marked.tsx";
import { PageButton } from "./page-button.tsx";
import { matches } from "./search.ts";
import { cutSentence, type CutSentence, textOfSpans } from "./sentence-cut.ts";

/** The video of the row. */
interface FeedbackVideo {
  /** The name of its project, in a list of all the projects. */
  readonly project?: string | null | undefined;
  readonly title: string;
  /** The time of the sentence. */
  readonly seconds?: number | null | undefined;
  /** Plays the video from the sentence. */
  readonly href?: string | null | undefined;
  /** The project does not have the video any more. */
  readonly deleted?: boolean | null | undefined;
}

/** What the video says at the place of the row. */
export type FeedbackSentence =
  | { readonly kind: "says"; readonly text: string }
  /** Another sentence is in its place. */
  | { readonly kind: "changed"; readonly before: NamedSentence; readonly after: NamedSentence }
  /** `by` does not have the sentence: "Draft", or "Revision 3". Null: the published video. */
  | { readonly kind: "gone"; readonly text: string; readonly by?: string | null | undefined };

interface NamedSentence {
  /** "Published", "Draft" or "Revision 3". */
  readonly name: string;
  readonly spans: readonly ChangeSpan[];
}

/** The button that moves the video above the list. */
export interface GoToSentence {
  /** Null: the page does not know the time. */
  readonly time?: string | null | undefined;
  /** The time, or the chapter: "Ch. 2". */
  readonly place: string;
  readonly onClick: (event: MouseEvent<HTMLElement>) => void;
}

/** The place in a video. */
export interface FeedbackPlace {
  /** Null: the list is below the video. */
  readonly video?: FeedbackVideo | null | undefined;
  /** Null: the video at the time of the row says the sentence. */
  readonly sentence?: FeedbackSentence | null | undefined;
  readonly goTo?: GoToSentence | null | undefined;
}

interface Marking {
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}

export function GoTo({ to: { time, place, onClick } }: { readonly to: GoToSentence }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<PlayIcon weight="fill" aria-hidden="true" className="text-accent" />}
      className="flex-none tabular-nums pointer-coarse:h-10"
      aria-label={`Go to ${place}`}
      onClick={onClick}
    >
      {time ?? place}
    </Button>
  );
}

function VideoName({
  capabilities,
  words,
  video: { title, seconds, href },
}: Marking & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly video: FeedbackVideo;
}) {
  const name = (
    <span className="min-w-0 wrap-anywhere">
      <Marked text={title} words={words} />
    </span>
  );
  if (href == null) {
    return (
      <span className="flex min-w-0 items-start gap-2 font-medium text-kumo-default">
        <FilmSlateIcon size={16} aria-hidden="true" className="mt-0.5 flex-none" />
        {name}
      </span>
    );
  }
  return (
    <PageButton
      capabilities={capabilities}
      href={href}
      variant="secondary"
      size="sm"
      icon={<PlayIcon weight="fill" aria-hidden="true" className="flex-none text-accent" />}
      className="h-auto min-h-7 w-auto max-w-full py-1 text-left text-[14px] leading-5 whitespace-normal pointer-coarse:min-h-10"
    >
      <span className="sr-only">Play </span>
      {seconds != null && <span className="mr-1 flex-none tabular-nums">{clockOf(seconds)}</span>}
      {name}
    </PageButton>
  );
}

/** The words of a sentence that show. `side`: it is the old or the new one of a change. */
function Pieces({
  of: { pieces, endOnWide, endOnPhone },
  side,
  words,
}: Marking & {
  readonly of: CutSentence;
  readonly side?: keyof typeof SIDE | null | undefined;
}) {
  return (
    <>
      {pieces.map(({ text, changed, onlyWide }, at) => {
        const part = <Marked text={text} words={words} />;
        const hidden = onlyWide ? "upto640:hidden" : "";
        return changed && side != null ? (
          <mark key={at} className={`rounded-sm text-inherit ${SIDE[side].words} ${hidden}`}>
            {part}
          </mark>
        ) : (
          <span key={at} className={hidden}>
            {part}
          </span>
        );
      })}
      {endOnWide && <span className="upto640:hidden"> …</span>}
      {endOnPhone && <span className="hidden upto640:inline"> …</span>}
    </>
  );
}

/** A sentence that is not in the video any more, or the new one in its place. */
function Side({
  side,
  name,
  of,
  words,
}: Marking & {
  readonly side: keyof typeof SIDE;
  /** Which text has it. */
  readonly name?: string | null | undefined;
  readonly of: CutSentence;
}) {
  const { name: said, mark, paragraph } = SIDE[side];
  return (
    <div className={`flex gap-3 rounded-md px-3 py-2 ${paragraph}`}>
      <span aria-hidden="true" className="w-2 flex-none">
        {mark}
      </span>
      <p className="m-0 min-w-0 flex-1 text-kumo-default">
        <span className="sr-only">{said}</span>
        {name != null && (
          <Badge variant="outline" className="float-right ml-3 upto640:float-none upto640:mr-2 upto640:ml-0">
            {name}
          </Badge>
        )}
        <Pieces of={of} side={side} words={words} />
      </p>
    </div>
  );
}

const whole = (spans: readonly ChangeSpan[]): CutSentence => ({
  pieces: spans.map((span) => ({ ...span, onlyWide: false })),
  endOnWide: false,
  endOnPhone: false,
  cut: null,
});

/** The sentence. A long one is cut, and a button shows all of it. When the search finds a word that the cut hides, all of it
 * shows. */
function Sentence({ sentence, words }: Marking & { readonly sentence: FeedbackSentence }) {
  const [all, setAll] = useState(false);
  const texts: readonly (readonly ChangeSpan[])[] =
    sentence.kind === "changed"
      ? [sentence.before.spans, sentence.after.spans]
      : [[{ text: sentence.text, changed: false }]];
  const short = texts.map(cutSentence);
  const seen = short.map(({ pieces }) => textOfSpans(pieces.filter(({ onlyWide }) => !onlyWide)));
  const hidesWord = (words ?? []).some((word) =>
    texts.some((spans, at) => matches([word], [textOfSpans(spans)]) && !matches([word], [seen[at] ?? ""])),
  );
  const cut = short.some((one) => one.cut === "everywhere")
    ? "everywhere"
    : short.some((one) => one.cut != null)
      ? "on a phone"
      : null;
  const [first, second] = all || hidesWord ? texts.map(whole) : short;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        {first != null && sentence.kind === "says" && (
          <p className="m-0 text-kumo-default">
            <Pieces of={first} words={words} />
          </p>
        )}
        {first != null && sentence.kind === "gone" && <Side side="before" of={first} words={words} />}
        {first != null && second != null && sentence.kind === "changed" && (
          <>
            <Side side="before" name={sentence.before.name} of={first} words={words} />
            <Side side="after" name={sentence.after.name} of={second} words={words} />
          </>
        )}
      </div>
      {cut != null && !hidesWord && (
        <Button
          variant="ghost"
          size="xs"
          icon={all ? <CaretUpIcon aria-hidden="true" /> : <CaretDownIcon aria-hidden="true" />}
          className={`-ml-1.5 self-start pointer-coarse:h-10 ${cut === "everywhere" ? "" : "hidden upto640:inline-flex"}`}
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show less" : "Show all"}
        </Button>
      )}
    </div>
  );
}

const BOX = "rounded-lg border border-kumo-hairline bg-kumo-elevated";

/** The place of a comment that is not on a sentence. */
export function WholeDraft() {
  return (
    <span className={`flex items-center gap-2 self-start px-3 py-2 font-medium text-kumo-default ${BOX}`}>
      <GitBranchIcon size={16} aria-hidden="true" />
      Whole draft
    </span>
  );
}

export function PlaceBox({
  capabilities,
  words,
  underLost,
  place: { video, sentence, goTo },
}: Marking & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The heading of the list says that the video does not have the sentence: the row has only the sentence. */
  readonly underLost: boolean;
  readonly place: FeedbackPlace;
}) {
  if (underLost && sentence != null) return <Sentence sentence={sentence} words={words} />;
  const state = sentence?.kind === "changed" ? "changed" : sentence?.kind === "gone" ? "removed" : null;
  const by = sentence?.kind === "gone" ? sentence.by : null;
  const left = video != null || goTo != null;
  return (
    <div className={`flex flex-col gap-3 p-4 upto640:p-3 ${BOX}`}>
      {(left || state != null) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {goTo != null && <GoTo to={goTo} />}
          {video != null && <VideoName capabilities={capabilities} video={video} words={words} />}
          {video?.project != null && (
            <span className="min-w-0 wrap-anywhere text-kumo-subtle">
              <Marked text={video.project} words={words} />
            </span>
          )}
          {video?.deleted === true && (
            <Badge variant="error" icon={<TrashIcon aria-hidden="true" />} className="flex-none">
              Video deleted
            </Badge>
          )}
          {state != null && (
            <span className={`flex flex-none items-center gap-1.5 ${left ? "ml-auto upto640:ml-0" : ""}`}>
              <ChangeBadge state={state} />
              {by != null && <Badge variant="outline">{by}</Badge>}
            </span>
          )}
        </div>
      )}
      {sentence != null && <Sentence sentence={sentence} words={words} />}
    </div>
  );
}
