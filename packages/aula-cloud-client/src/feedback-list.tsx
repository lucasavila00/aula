// The lists of issues and of comments: a flat one, whose rows open a page, and the ones below a video, in the order of the
// video. feedback-item.tsx draws each row.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Text } from "@cloudflare/kumo";
import { PlayIcon } from "@phosphor-icons/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { placeOf, startOf } from "./clock.ts";
import { type Feedback, FeedbackItem } from "./feedback-item.tsx";
import type { VideoParagraph } from "./generated/contract.ts";
import { LinkRow } from "./link-row.tsx";
import type { BelowVideo } from "./way-back.tsx";

interface ListProps {
  /** The rows have their ids. */
  readonly codeMode: boolean;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}

/** A list with the place of each row in the row. */
export function FeedbackList({
  capabilities,
  items,
  ...row
}: ListProps & { readonly capabilities: Capabilities<CloudInertiaCapability>; readonly items: readonly Feedback[] }) {
  return (
    <LayerCard render={<ul />}>
      {items.map((item) => (
        <LinkRow key={item.id} as="li">
          <FeedbackItem capabilities={capabilities} {...row} item={item} />
        </LinkRow>
      ))}
    </LayerCard>
  );
}

/** A row of a list below a video. */
export interface FeedbackAt {
  readonly item: Feedback;
  /** The sentence in the video. Null: the video does not say it. */
  readonly at: Pick<VideoParagraph, "chapter" | "number"> | null | undefined;
}

/** The rows of one sentence. */
interface OfSentence {
  /** Null: the video does not say the sentence. */
  readonly paragraph: VideoParagraph | null | undefined;
  readonly items: readonly Feedback[];
}

/** The rows that have their sentence in the video, by sentence and in the order of the video, and those that do not. */
function inOrder({ paragraphs }: BelowVideo, rows: readonly FeedbackAt[]) {
  const isAt = ({ chapter, number }: VideoParagraph, { at }: FeedbackAt) =>
    at?.chapter === chapter && at.number === number;
  const itemsOf = (some: readonly FeedbackAt[]) => some.map(({ item }) => item);
  const said = paragraphs
    .map((paragraph) => ({ paragraph, items: itemsOf(rows.filter((row) => isAt(paragraph, row))) }))
    .filter(({ items }) => items.length > 0);
  const lost = rows.filter((row) => !paragraphs.some((paragraph) => isAt(paragraph, row)));
  return { said, lost: itemsOf(lost).map((item): OfSentence => ({ paragraph: null, items: [item] })) };
}

/** The rows of some sentences. The time of a sentence is at the left, and a click on it moves the video there. */
function Sentences({
  capabilities,
  sentences,
  video: { narrator, way, row: kind },
  ...row
}: ListProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly sentences: readonly OfSentence[];
  readonly video: BelowVideo;
}) {
  return (
    <LayerCard render={<ul />}>
      {sentences.map(({ paragraph, items }) => (
        <li
          key={items[0]?.id}
          className={`flex border-b border-kumo-hairline py-3 pr-4 last:border-b-0 ${paragraph == null ? "pl-15 upto640:pl-4" : ""}`}
        >
          {paragraph != null && (
            <button
              type="button"
              aria-label={`Go to ${placeOf(paragraph, narrator)}`}
              className="-my-3 flex w-15 flex-none cursor-pointer items-start border-0 bg-transparent py-3 pl-4 text-left text-accent tabular-nums hover:underline focus-visible:-outline-offset-4"
              onClick={(event) => way.go(event, paragraph, kind)}
            >
              {startOf(paragraph, narrator) ?? <PlayIcon aria-hidden="true" size={16} className="my-0.5" />}
            </button>
          )}
          <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-4 p-0">
            {items.map((item) => (
              <li key={item.id}>
                <FeedbackItem capabilities={capabilities} {...row} item={item} />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </LayerCard>
  );
}

/** A list below a video, in the order of the video. The rows whose sentence is not in the video are first. */
export function FeedbackInOrder({
  capabilities,
  rows,
  ...list
}: ListProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly rows: readonly FeedbackAt[];
  readonly video: BelowVideo;
}) {
  const { said, lost } = inOrder(list.video, rows);
  return <Sentences capabilities={capabilities} {...list} sentences={[...lost, ...said]} />;
}

/** The lists below a video, one for each chapter. The rows whose sentence is not in the video are first, below the heading
 * `lost`. */
export function FeedbackByChapter({
  capabilities,
  rows,
  lost: heading,
  ...list
}: ListProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly rows: readonly FeedbackAt[];
  readonly video: BelowVideo;
  readonly lost: string;
}) {
  const { said, lost } = inOrder(list.video, rows);
  const chapters = [...Map.groupBy(said, ({ paragraph }) => paragraph.chapterNumber).entries()];
  return (
    <>
      {lost.length > 0 && (
        <div className="flex flex-col gap-2">
          <Text variant="secondary" size="sm" bold as="h3">
            <span className="text-kumo-warning">{heading}</span>
          </Text>
          <Sentences capabilities={capabilities} {...list} sentences={lost} />
        </div>
      )}
      {chapters.map(([number, sentences]) => (
        <div key={number} className="flex flex-col gap-2 wrap-anywhere">
          <Text variant="secondary" size="sm" bold as="h3">
            {`Chapter ${String(number)} · ${String(sentences[0]?.paragraph.title)}`}
          </Text>
          <Sentences capabilities={capabilities} {...list} sentences={sentences} />
        </div>
      ))}
    </>
  );
}
