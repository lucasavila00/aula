// The lists of issues and of comments: a flat one, and the ones below a video, in the order of the
// video. feedback-item.tsx draws each row.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Text } from "@cloudflare/kumo";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { chapterName } from "./clock.ts";
import { type Feedback, FeedbackItem } from "./feedback-item.tsx";
import { GoTo } from "./feedback-place.tsx";
import type { VideoParagraph } from "./generated/contract.ts";
import { type BelowVideo, goToOf } from "./way-back.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The space between two rows is more than between the parts of one. */
const LIST = "m-0 flex list-none flex-col gap-4 p-0";
const CARD = "p-6 upto640:p-4 upto640:py-5";

interface ListProps {
  /** The rows have their ids. */
  readonly codeMode: boolean;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}

/** A list with the place of each row in the row. */
export function FeedbackList({
  capabilities,
  strings,
  items,
  ...row
}: ListProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly items: readonly Feedback[];
}) {
  return (
    <ul className={LIST}>
      {items.map((item) => (
        <LayerCard key={item.id} render={<li />} className={CARD}>
          <FeedbackItem capabilities={capabilities} strings={strings} {...row} item={item} />
        </LayerCard>
      ))}
    </ul>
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

/** The rows of some sentences: a card for each sentence. The time of a sentence is at the left, or above its rows on a phone,
 * and a click on it moves the video there. */
function Sentences({
  capabilities,
  strings,
  sentences,
  video,
  ...row
}: ListProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly sentences: readonly OfSentence[];
  readonly video: BelowVideo;
  /** The heading of the list says that the video does not have the sentences. */
  readonly underLost: boolean;
}) {
  return (
    <ul className={LIST}>
      {sentences.map(({ paragraph, items }) => {
        const goTo = goToOf(strings, paragraph, video);
        return (
          <LayerCard key={items[0]?.id} render={<li />} className={`flex gap-4 upto640:flex-col ${CARD}`}>
            {goTo != null && (
              <div className="w-18 flex-none pt-0.5">
                <GoTo strings={strings} to={goTo} />
              </div>
            )}
            <ul className="m-0 min-w-0 flex-1 list-none p-0">
              {items.map((item) => (
                <li key={item.id} className="border-t border-kumo-line py-6 first:border-t-0 first:pt-0 last:pb-0">
                  <FeedbackItem capabilities={capabilities} strings={strings} {...row} item={item} />
                </li>
              ))}
            </ul>
          </LayerCard>
        );
      })}
    </ul>
  );
}

/** A list below a video, in the order of the video. The rows whose sentence is not in the video are first. */
export function FeedbackInOrder({
  capabilities,
  strings,
  rows,
  ...list
}: ListProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly rows: readonly FeedbackAt[];
  readonly video: BelowVideo;
}) {
  const { said, lost } = inOrder(list.video, rows);
  return (
    <Sentences
      capabilities={capabilities}
      strings={strings}
      {...list}
      sentences={[...lost, ...said]}
      underLost={false}
    />
  );
}

/** The lists below a video, one for each chapter. The rows whose sentence is not in the video are first, below the heading
 * `lost`. */
export function FeedbackByChapter({
  capabilities,
  strings,
  rows,
  lost: heading,
  ...list
}: ListProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly rows: readonly FeedbackAt[];
  readonly video: BelowVideo;
  readonly lost: string;
}) {
  const { said, lost } = inOrder(list.video, rows);
  const chapters = [...Map.groupBy(said, ({ paragraph }) => paragraph.chapterNumber).entries()];
  return (
    <>
      {lost.length > 0 && (
        <div className="flex flex-col gap-3">
          <Text variant="secondary" size="sm" bold as="h3">
            <span className="text-kumo-warning">{heading}</span>
          </Text>
          <Sentences capabilities={capabilities} strings={strings} {...list} sentences={lost} underLost />
        </div>
      )}
      {chapters.map(([number, sentences]) => (
        <div key={number} className="flex flex-col gap-3 wrap-anywhere">
          <Text variant="secondary" size="sm" bold as="h3">
            {`${chapterName(strings, number)} · ${String(sentences[0]?.paragraph.title)}`}
          </Text>
          <Sentences capabilities={capabilities} strings={strings} {...list} sentences={sentences} underLost={false} />
        </div>
      ))}
    </>
  );
}
