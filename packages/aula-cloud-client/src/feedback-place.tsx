// The place of an issue or of a comment in a video: the link that plays it, and the sentence that the video says or said there.
// It is a box of its own, so a person sees that these are not the words of a person. feedback-item.tsx has the row.
import type { Capabilities } from "@beff/diy";
import { Badge, Button } from "@cloudflare/kumo";
import { CaretDownIcon, CaretUpIcon, FilmSlateIcon, GitBranchIcon, PlayIcon, TrashIcon } from "@phosphor-icons/react";
import { clockOf } from "aula-ui/clock";
import { type MouseEvent, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { ChangeBadge, ChangedWords, ChangeSide, type SIDE } from "./changes.tsx";
import type { ChangeSpan } from "./generated/contract.ts";
import { Marked } from "./marked.tsx";
import { PageButton } from "./page-button.tsx";
import { cutSentence, type CutSentence, type Sides, textOfSpans } from "./sentence-cut.ts";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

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
  /** The published video does not have these words. It can have other words in their place: the page does not know. */
  | { readonly kind: "said"; readonly text: string }
  /** `by` does not have the sentence, and no other one is in its place: "Draft", or "Revision 3". */
  | { readonly kind: "gone"; readonly text: string; readonly by: string };

interface NamedSentence {
  /** "Published", "Draft" or "Revision 3". */
  readonly name: string;
  readonly spans: readonly ChangeSpan[];
}

/** The button that moves the video above the list. */
export interface GoToSentence {
  /** Null: the page does not know the time. */
  readonly time?: string | null | undefined;
  /** The time, or the chapter: "Chapter 2". */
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

export function GoTo({
  strings,
  to: { time, place, onClick },
}: {
  readonly strings: CloudStrings;
  readonly to: GoToSentence;
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<PlayIcon weight="fill" aria-hidden="true" className="text-accent" />}
      className="flex-none tabular-nums pointer-coarse:h-10"
      aria-label={fill(strings.feedback.goTo, { place })}
      onClick={onClick}
    >
      {time ?? place}
    </Button>
  );
}

function VideoName({
  capabilities,
  strings,
  words,
  video: { title, seconds, href },
}: Marking & {
  readonly strings: CloudStrings;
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
      <span className="sr-only">{strings.feedback.play} </span>
      {seconds != null && <span className="mr-1 flex-none tabular-nums">{clockOf(seconds)}</span>}
      {name}
    </PageButton>
  );
}

/** The sentence as one width of the window shows it. */
function Shown({
  strings,
  sentence,
  sides,
  words,
}: Marking & { readonly strings: CloudStrings; readonly sentence: FeedbackSentence; readonly sides: Sides }) {
  const [first = [], second = []] = sides;
  if (sentence.kind === "changed") {
    return (
      <div className="flex flex-col gap-1">
        <NamedSide strings={strings} side="before" name={sentence.before.name} spans={first} words={words} />
        <NamedSide strings={strings} side="after" name={sentence.after.name} spans={second} words={words} />
      </div>
    );
  }
  if (sentence.kind === "gone") return <NamedSide strings={strings} side="before" spans={first} words={words} />;
  return (
    <p className="m-0 text-kumo-default">
      <Marked text={textOfSpans(first)} words={words} />
    </p>
  );
}

function NamedSide({
  strings,
  side,
  name,
  spans,
  words,
}: Marking & {
  readonly strings: CloudStrings;
  readonly side: keyof typeof SIDE;
  /** Which text has it. */
  readonly name?: string | null | undefined;
  readonly spans: readonly ChangeSpan[];
}) {
  return (
    <ChangeSide strings={strings} side={side}>
      <span className="min-w-0 flex-1 text-kumo-default">
        {name != null && (
          <Badge variant="outline" className="float-right ml-3 upto640:float-none upto640:mr-2 upto640:ml-0">
            {name}
          </Badge>
        )}
        <ChangedWords side={side} spans={spans} words={words} />
      </span>
    </ChangeSide>
  );
}

/** The sentence. A long one is cut, and a button shows all of it. A phone shows less than a computer. */
function Sentence({
  strings,
  sentence,
  words,
}: Marking & { readonly strings: CloudStrings; readonly sentence: FeedbackSentence }) {
  const [all, setAll] = useState(false);
  const sides: Sides =
    sentence.kind === "changed"
      ? [sentence.before.spans, sentence.after.spans]
      : [[{ text: sentence.text, changed: false }]];
  const [computer, phone] = [cutSentence(sides, "computer", words), cutSentence(sides, "phone", words)];
  const shown = (view: CutSentence) => (
    <Shown strings={strings} sentence={sentence} sides={all && view.cut ? sides : view.sides} words={words} />
  );
  const isSame = computer.sides.every((spans, at) => textOfSpans(spans) === textOfSpans(phone.sides[at] ?? []));
  return (
    <div className="flex flex-col gap-2">
      {isSame ? (
        shown(computer)
      ) : (
        <>
          <div className="upto640:hidden">{shown(computer)}</div>
          <div className="hidden upto640:block">{shown(phone)}</div>
        </>
      )}
      {(computer.cut || phone.cut) && (
        <Button
          variant="ghost"
          size="xs"
          icon={all ? <CaretUpIcon aria-hidden="true" /> : <CaretDownIcon aria-hidden="true" />}
          className={`-ml-1.5 self-start pointer-coarse:h-10 ${computer.cut ? "" : "hidden upto640:inline-flex"} ${phone.cut ? "" : "upto640:hidden"}`}
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? strings.feedback.showLess : strings.feedback.showAll}
        </Button>
      )}
    </div>
  );
}

const BOX = "rounded-lg border border-kumo-hairline bg-kumo-elevated";

/** The place of a comment that is not on a sentence. */
export function WholeDraft({ strings }: { readonly strings: CloudStrings }) {
  return (
    <span className={`flex items-center gap-2 self-start px-3 py-2 font-medium text-kumo-default ${BOX}`}>
      <GitBranchIcon size={16} aria-hidden="true" />
      {strings.feedback.wholeDraft}
    </span>
  );
}

export function PlaceBox({
  capabilities,
  strings,
  words,
  underLost,
  place: { video, sentence, goTo },
}: Marking & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The heading of the list says that the video does not have the sentence: the box does not say it again. */
  readonly underLost: boolean;
  readonly place: FeedbackPlace;
}) {
  if (underLost && sentence?.kind === "gone") return <Sentence strings={strings} sentence={sentence} words={words} />;
  const state = sentence?.kind === "changed" ? "changed" : sentence?.kind === "gone" ? "removed" : null;
  const isOld = sentence?.kind === "said" && !underLost;
  const left = video != null || goTo != null;
  return (
    <div className={`flex flex-col gap-3 p-4 upto640:p-3 ${BOX}`}>
      {(left || state != null || isOld) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {goTo != null && <GoTo strings={strings} to={goTo} />}
          {video != null && <VideoName capabilities={capabilities} strings={strings} video={video} words={words} />}
          {video?.project != null && (
            <span className="min-w-0 wrap-anywhere text-kumo-subtle">
              <Marked text={video.project} words={words} />
            </span>
          )}
          {video?.deleted === true && (
            <Badge variant="error" icon={<TrashIcon aria-hidden="true" />} className="flex-none">
              {strings.feedback.videoDeleted}
            </Badge>
          )}
          {state != null && (
            <span className={`flex flex-none items-center gap-1.5 ${left ? "ml-auto upto640:ml-0" : ""}`}>
              <ChangeBadge strings={strings} state={state} />
              {sentence?.kind === "gone" && <Badge variant="outline">{sentence.by}</Badge>}
            </span>
          )}
          {isOld && (
            <Badge variant="outline" className={left ? "ml-auto flex-none upto640:ml-0" : "flex-none"}>
              {strings.feedback.oldSentence}
            </Badge>
          )}
        </div>
      )}
      {sentence != null && <Sentence strings={strings} sentence={sentence} words={words} />}
    </div>
  );
}
