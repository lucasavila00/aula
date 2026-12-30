// The one look of what a person wrote about a video: an issue on a published video, and a comment on a draft (ADR 37). The
// words of the person are first. Below them: the person and the day, the place in the video, and the answers. A list gives
// data and menu items, and no markup. The lists are in feedback-list.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, DropdownMenu, Link } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";
import { clockOf } from "aula-ui/clock";
import { type MouseEvent, type ReactNode, useRef } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { Person } from "./done-by.tsx";
import { DraftLink } from "./draft-link.tsx";
import type { ClosingDraft, CommentAnswer } from "./generated/contract.ts";
import { RowLink, RowPart } from "./link-row.tsx";
import { Marked } from "./marked.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { day, shortTime } from "./page-texts.ts";
import { CodeId } from "./videos.tsx";

/** The words of a person or of their agent. */
interface FeedbackText extends Pick<CommentAnswer, "text" | "person" | "platform" | "time"> {
  /** The number of the revision of a comment on a draft. */
  readonly revision?: number | null | undefined;
}

/** The video of the row. */
interface FeedbackVideo {
  /** The name of its project, in a list of all the projects. */
  readonly project?: string | null | undefined;
  readonly title: string;
  /** The time of the sentence. */
  readonly seconds?: number | null | undefined;
  /** Plays the video from the sentence. It is the link of the whole row, which is a `LinkRow`. */
  readonly href?: string | null | undefined;
  /** Why the row does not play the video. */
  readonly lost?: string | null | undefined;
}

/** What the video says at the place of the row. */
export type FeedbackSentence =
  | { readonly kind: "says"; readonly text: string }
  /** The video said it before. */
  | { readonly kind: "said"; readonly text: string }
  /** Another sentence is in its place. `name` is "Published", "Draft" or "Revision 3". */
  | { readonly kind: "changed"; readonly before: NamedSentence; readonly after: NamedSentence }
  /** `by` does not have the sentence: "The draft", or "Revision 3". */
  | { readonly kind: "gone"; readonly text: string; readonly by: string };

interface NamedSentence {
  readonly name: string;
  readonly text: string;
}

/** The place in a video. */
interface FeedbackPlace {
  /** Null: the list is below the video. */
  readonly video?: FeedbackVideo | null | undefined;
  /** Null: the video at the time of the row says the sentence. */
  readonly sentence?: FeedbackSentence | null | undefined;
  /** The button that moves the video above the list. */
  readonly goTo?:
    | { readonly time: string; readonly onClick: (event: MouseEvent<HTMLElement>) => void }
    | null
    | undefined;
}

export type FeedbackAnswer =
  | (FeedbackText & {
      readonly kind: "text";
      /** What the answer did: "closed it". */
      readonly did?: ReactNode | null | undefined;
    })
  | {
      readonly kind: "version";
      /** The published version that closed the issue. */
      readonly version: number;
      /** ISO 8601. */
      readonly time: string;
      /** The draft that the version is. Null: the list does not name it. */
      readonly draft?: ClosingDraft | null | undefined;
    };

interface FeedbackMenuItem {
  readonly name: string;
  /** `more` is the "…" button. */
  readonly onClick: (more: HTMLButtonElement | null | undefined) => void;
}

/** An issue, or a comment. */
export interface Feedback extends FeedbackText {
  readonly id: string;
  /** The addresses of the organization and of the project. */
  readonly org: string;
  readonly address: string;
  readonly badge?: string | null | undefined;
  /** Null: it is on a whole draft, or the row does not show its place. */
  readonly place?: FeedbackPlace | null | undefined;
  /** The open drafts whose publish closes it. */
  readonly drafts?: readonly ClosingDraft[] | null | undefined;
  /** The oldest first. */
  readonly answers?: readonly FeedbackAnswer[] | null | undefined;
  /** Null: the person can do nothing with it. */
  readonly menu?:
    | {
        /** What the menu is about, for a screen reader: "the issue of ana@example.com". */
        readonly name: string;
        readonly items: readonly FeedbackMenuItem[];
      }
    | null
    | undefined;
}

/** What each part with a text gets. */
interface Marking {
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}

/** The quiet line: the person and the day, then the revision, and what the text did. A long email is cut, so the day stays
 * beside it. */
function Byline({
  said: { person, platform, time, revision },
  did,
  id,
  badge,
  words,
}: Marking & {
  readonly said: FeedbackText;
  readonly did?: ReactNode | null | undefined;
  /** The id, in code mode. */
  readonly id?: string | null | undefined;
  readonly badge?: string | null | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 text-[13px] leading-5 text-kumo-subtle">
      <span className="flex max-w-full min-w-0 whitespace-pre">
        <Person email={person} words={words} />
        {platform === "mcp" && "'s agent"}
        {" · "}
        <time dateTime={time} title={shortTime(time)}>
          {day(time)}
        </time>
      </span>
      {revision != null && <span>· Revision {revision}</span>}
      {did != null && <span>· {did}</span>}
      {id != null && (
        <span>
          · <CodeId>{`#${id.slice(0, 8)}`}</CodeId>
        </span>
      )}
      {badge != null && <Badge variant="secondary">{badge}</Badge>}
    </div>
  );
}

function Words({ text, words }: Marking & { readonly text: string }) {
  return (
    <p className="m-0 whitespace-pre-wrap text-kumo-default">
      <Marked text={text} words={words} />
    </p>
  );
}

/** The title of the video and the time. */
function VideoLine({
  capabilities,
  words,
  video: { project, title, seconds, href, lost },
}: Marking & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly video: FeedbackVideo;
}) {
  const name = (
    <>
      <Marked text={title} words={words} />
      {seconds != null && ` · ${clockOf(seconds)}`}
    </>
  );
  return (
    <p className="m-0">
      {project != null && (
        <>
          <Marked text={project} words={words} /> ·{" "}
        </>
      )}
      {href == null ? (
        <span className="font-medium text-kumo-default">{name}</span>
      ) : (
        <RowLink capabilities={capabilities} href={href}>
          {name}
        </RowLink>
      )}
      {lost != null && (
        <>
          {" "}
          · <span className="text-kumo-warning">{lost}</span>
        </>
      )}
    </p>
  );
}

function Sentence({ sentence, words }: Marking & { readonly sentence: FeedbackSentence }) {
  const quote = (text: string) => <Marked text={`“${text}”`} words={words} />;
  if (sentence.kind === "changed") {
    const { before, after } = sentence;
    return (
      <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt>{before.name}</dt>
        <dd className="m-0">{quote(before.text)}</dd>
        <dt>{after.name}</dt>
        <dd className="m-0 text-kumo-default">{quote(after.text)}</dd>
      </dl>
    );
  }
  return (
    <>
      <p className="m-0">
        {sentence.kind === "said" && "The sentence was: "}
        {quote(sentence.text)}
      </p>
      {sentence.kind === "gone" && <p className="m-0 text-kumo-default">{sentence.by} does not say this.</p>}
    </>
  );
}

function Answer({
  capabilities,
  words,
  org,
  address,
  answer,
}: Marking &
  Pick<Feedback, "org" | "address"> & {
    readonly capabilities: Capabilities<CloudInertiaCapability>;
    readonly answer: FeedbackAnswer;
  }) {
  if (answer.kind === "text") {
    return (
      <div className="flex flex-col gap-0.5">
        <Words text={answer.text} words={words} />
        <Byline said={answer} did={answer.did} words={words} />
      </div>
    );
  }
  const { version, time, draft } = answer;
  return (
    <p className="m-0 text-kumo-default">
      {draft == null ? (
        "Fixed in "
      ) : (
        <>
          The draft{" "}
          <RowPart inText>
            <DraftLink capabilities={capabilities} org={org} address={address} {...draft} words={words} />
          </RowPart>{" "}
          fixed it in{" "}
        </>
      )}
      <RowPart inText>
        <Link
          variant="plain"
          render={
            <InertiaLink
              capabilities={capabilities}
              to="/{org}/projects/{address}/history/{version}"
              params={{ org, address, version }}
            />
          }
        >
          <Marked text={`version ${String(version)}`} words={words} />
        </Link>
      </RowPart>{" "}
      <span className="text-[13px] text-kumo-subtle">
        ·{" "}
        <time dateTime={time} title={shortTime(time)}>
          {day(time)}
        </time>
      </span>
    </p>
  );
}

function Menu({ menu: { name, items } }: { readonly menu: NonNullable<Feedback["menu"]> }) {
  const more = useRef<HTMLButtonElement>(null);
  return (
    <RowPart>
      <MoreMenu name={name} button={more}>
        {items.map((item) => (
          <DropdownMenu.Item key={item.name} onClick={() => item.onClick(more.current)}>
            {item.name}
          </DropdownMenu.Item>
        ))}
      </MoreMenu>
    </RowPart>
  );
}

/** One issue or one comment. On a phone the menu is at the end of the quiet line, so the text has all the width. */
export function FeedbackItem({
  capabilities,
  codeMode,
  words,
  item: { id, org, address, badge, place, drafts, answers, menu, ...said },
}: Marking & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The row has its id. */
  readonly codeMode: boolean;
  readonly item: Feedback;
}) {
  const of = { words, org, address };
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 upto640:gap-x-1 wrap-anywhere">
      <div className="upto640:col-span-2">
        <Words text={said.text} words={words} />
      </div>
      <div className="col-start-1 min-w-0">
        <Byline said={said} id={codeMode ? id : null} badge={badge} words={words} />
      </div>
      {menu != null && (
        <div className="col-start-2 row-start-1 -my-2 -mr-2 flex self-start upto640:row-start-2">
          <Menu menu={menu} />
        </div>
      )}
      <div className="col-span-2 mt-1 flex flex-col gap-1 text-[13px] leading-5 text-kumo-subtle empty:hidden">
        {place?.video != null && <VideoLine capabilities={capabilities} video={place.video} words={words} />}
        {place?.sentence != null && <Sentence sentence={place.sentence} words={words} />}
        {place?.goTo != null && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 self-start pointer-coarse:h-10"
            onClick={place.goTo.onClick}
          >
            Go to {place.goTo.time}
          </Button>
        )}
        {drafts?.map((draft) => (
          <p key={draft.branch} className="m-0">
            The draft{" "}
            <RowPart inText>
              <DraftLink capabilities={capabilities} {...of} {...draft} />
            </RowPart>{" "}
            closes it when it is published.
          </p>
        ))}
        {answers != null && answers.length > 0 && (
          <ol className="mt-1 mb-0 flex list-none flex-col gap-3 border-l-2 border-kumo-hairline p-0 pl-3 text-[14px]">
            {answers.map((answer, at) => (
              <li key={at}>
                <Answer capabilities={capabilities} {...of} answer={answer} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
