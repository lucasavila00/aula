// The one look of what a person wrote about a video: an issue on a published video, and a comment on a draft (ADR 37). The
// person and their words are first. Below them: the place in the video (feedback-place.tsx), then the answers, and what each
// did, one below the other on a line. A list gives data and menu items, and no markup. The lists are in feedback-list.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, DropdownMenu } from "@cloudflare/kumo";
import { ArrowCounterClockwiseIcon, CheckCircleIcon, GitBranchIcon, RocketLaunchIcon } from "@phosphor-icons/react";
import { type ReactNode, useRef } from "react";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { DraftLink } from "./draft-link.tsx";
import { Face } from "./face.tsx";
import { type FeedbackPlace, PlaceBox, WholeDraft } from "./feedback-place.tsx";
import type { ClosingDraft, CommentAnswer } from "./generated/contract.ts";
import { LocalDay } from "./local-time.tsx";
import { Marked } from "./marked.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { PageLink } from "./page-link.tsx";
import { CodeId } from "./videos.tsx";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The words of a person or of their agent. */
type FeedbackText = Pick<CommentAnswer, "text" | "person" | "platform" | "time">;

export type FeedbackAnswer =
  /** `did` is what the answer did to the comment or to the issue, and `revision` the revision that did it. */
  | (FeedbackText & Pick<CommentAnswer, "did" | "revision"> & { readonly kind: "text" })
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
  /** The number of the revision of a comment on a draft. */
  readonly revision?: number | null | undefined;
  /** `whole draft`: a comment that is not on a sentence. Null: the row does not show its place. */
  readonly place?: FeedbackPlace | "whole draft" | null | undefined;
  /** The open drafts whose publish closes it. */
  readonly drafts?: readonly ClosingDraft[] | null | undefined;
  /** The oldest first. */
  readonly answers?: readonly FeedbackAnswer[] | null | undefined;
  /** Null: the person can do nothing with it. */
  readonly menu?:
    | {
        /** The label of its button: "More about the issue of ana@example.com". */
        readonly label: string;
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

/** The email of a person: what is before the @ is strong. A long one is cut at its end. */
function Name({
  strings,
  said: { person, platform },
  words,
}: Marking & { readonly strings: CloudStrings; readonly said: FeedbackText }) {
  const at = person.lastIndexOf("@");
  return (
    <span className="flex max-w-full min-w-0 items-center gap-2">
      <span className="block min-w-0 truncate" title={person}>
        <span className="font-semibold text-kumo-default">
          <Marked text={person.slice(0, at)} words={words} />
        </span>
        <span className="text-kumo-subtle">
          <Marked text={person.slice(at)} words={words} />
        </span>
      </span>
      {platform === "mcp" && (
        <Badge variant="secondary" className="flex-none">
          {strings.feedback.agent}
        </Badge>
      )}
    </span>
  );
}

const Day = ({
  capabilities,
  strings,
  time,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
  readonly strings: CloudStrings;
  readonly time: string;
}) => (
  <span className="flex-none text-kumo-subtle">
    <LocalDay capabilities={capabilities} strings={strings} time={time} />
  </span>
);

/** One step below the row, on the line that goes from step to step. `close`: the next step belongs to it. */
function Step({
  icon,
  close,
  children,
}: {
  readonly icon: ReactNode;
  readonly close?: boolean | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <li
      className={`relative grid grid-cols-[24px_minmax(0,1fr)] gap-x-3 before:absolute before:top-0 before:bottom-0 before:left-3 before:w-px before:bg-kumo-line first:pt-6 last:pb-0 last:before:bottom-auto last:before:h-3 first:last:before:h-9 ${close === true ? "pb-3" : "pb-6"}`}
    >
      <span className="relative flex size-6 items-center justify-center bg-kumo-base">{icon}</span>
      {children}
    </li>
  );
}

/** What an answer or a publish did, with its icon. */
const EVENT = {
  close: { Icon: CheckCircleIcon, colour: "bg-kumo-success-tint text-kumo-success" },
  open: { Icon: ArrowCounterClockwiseIcon, colour: "bg-kumo-info-tint text-kumo-info" },
  publish: { Icon: RocketLaunchIcon, colour: "bg-kumo-success-tint text-kumo-success" },
} as const;

function EventStep({
  strings,
  did,
  children,
}: {
  readonly strings: CloudStrings;
  readonly did: keyof typeof EVENT;
  readonly children?: ReactNode | null | undefined;
}) {
  const { Icon, colour } = EVENT[did];
  return (
    <Step
      icon={
        <span className={`flex size-6 items-center justify-center rounded-full ring-1 ring-current/25 ${colour}`}>
          <Icon size={16} weight="bold" aria-hidden="true" />
        </span>
      }
    >
      <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex-none font-medium text-kumo-default">{strings.feedback.did[did]}</span>
        {children}
      </div>
    </Step>
  );
}

function Answer({
  capabilities,
  strings,
  words,
  org,
  address,
  answer,
}: Marking &
  Pick<Feedback, "org" | "address"> & {
    readonly strings: CloudStrings;
    readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
    readonly answer: FeedbackAnswer;
  }) {
  if (answer.kind === "text") {
    const { person, platform, time, text, did, revision } = answer;
    return (
      <>
        <Step icon={<Face email={person} agent={platform === "mcp"} size={24} />} close={did != null}>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-h-6 min-w-0 items-center gap-2">
              <Name strings={strings} said={answer} words={words} />
              <Day capabilities={capabilities} strings={strings} time={time} />
            </div>
            <p className="m-0 whitespace-pre-wrap text-kumo-default">
              <Marked text={text} words={words} />
            </p>
          </div>
        </Step>
        {did != null && (
          <EventStep strings={strings} did={did}>
            {revision != null && <Badge variant="outline">{fill(strings.draft.revision, { number: revision })}</Badge>}
          </EventStep>
        )}
      </>
    );
  }
  const { version, time, draft } = answer;
  return (
    <EventStep strings={strings} did="publish">
      <PageLink
        capabilities={capabilities}
        to="/{org}/projects/{address}/history/{version}"
        params={{ org, address, version }}
      >
        <Marked text={fill(strings.versions.version, { number: version })} words={words} />
      </PageLink>
      {draft != null && <DraftLink capabilities={capabilities} org={org} address={address} {...draft} words={words} />}
      <Day capabilities={capabilities} strings={strings} time={time} />
    </EventStep>
  );
}

function Menu({ menu: { label, items } }: { readonly menu: NonNullable<Feedback["menu"]> }) {
  const more = useRef<HTMLButtonElement>(null);
  return (
    <span className="-my-1 -mr-2 flex flex-none self-start">
      <MoreMenu label={label} button={more}>
        {items.map((item) => (
          <DropdownMenu.Item key={item.name} onClick={() => item.onClick(more.current)}>
            {item.name}
          </DropdownMenu.Item>
        ))}
      </MoreMenu>
    </span>
  );
}

/** One issue or one comment. On a phone the day is below the name, and all that is below them has the full width. */
export function FeedbackItem({
  capabilities,
  strings,
  codeMode,
  underLost,
  words,
  item: { id, org, address, revision, place, drafts, answers, menu, ...said },
}: Marking & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  /** The row has its id. */
  readonly codeMode: boolean;
  /** The heading of the list says that the video does not have the sentence. */
  readonly underLost?: boolean | null | undefined;
  readonly item: Feedback;
}) {
  /** Without a box above it, the line starts below the words. */
  const steps = `m-0 list-none p-0 ${place == null ? "mt-2" : ""}`;
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[32px_minmax(0,1fr)] gap-x-3 wrap-anywhere">
      <Face email={said.person} agent={said.platform === "mcp"} size={32} />
      <div className="flex min-h-8 min-w-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-x-2 upto640:flex-col upto640:items-start upto640:gap-y-1">
          <Name strings={strings} said={said} words={words} />
          <span className="flex flex-none items-center gap-2">
            <Day capabilities={capabilities} strings={strings} time={said.time} />
            {revision != null && <Badge variant="outline">{fill(strings.draft.revision, { number: revision })}</Badge>}
            {codeMode && (
              <span className="text-kumo-subtle">
                <CodeId>{`#${id.slice(0, 8)}`}</CodeId>
              </span>
            )}
          </span>
        </div>
        {menu != null && <Menu menu={menu} />}
      </div>
      <div className="col-start-2 flex min-w-0 flex-col upto640:col-span-2 upto640:col-start-1">
        <p className="m-0 mt-2 max-w-[80ch] text-[16px] leading-6 whitespace-pre-wrap text-kumo-default upto640:mt-4">
          <Marked text={said.text} words={words} />
        </p>
        {place != null && (
          <div className="mt-6 flex flex-col">
            {place === "whole draft" ? (
              <WholeDraft strings={strings} />
            ) : (
              <PlaceBox
                capabilities={capabilities}
                strings={strings}
                place={place}
                words={words}
                underLost={underLost === true}
              />
            )}
          </div>
        )}
        {drafts != null && drafts.length > 0 && (
          <ul className={steps}>
            {drafts.map((draft) => (
              <Step key={draft.branch} icon={<GitBranchIcon size={16} aria-hidden="true" />}>
                <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2">
                  <span className="flex-none text-kumo-default">{strings.feedback.closesWith}</span>
                  <DraftLink capabilities={capabilities} org={org} address={address} {...draft} words={words} />
                </div>
              </Step>
            ))}
          </ul>
        )}
        {answers != null && answers.length > 0 && (
          <ol className={steps}>
            {answers.map((answer, at) => (
              <Answer
                key={at}
                capabilities={capabilities}
                strings={strings}
                words={words}
                org={org}
                address={address}
                answer={answer}
              />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
