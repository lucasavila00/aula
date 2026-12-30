// Design A: one column. The words of a person are first, the video is a quote below them, and the answers are a timeline.
import { Badge, LayerCard } from "@cloudflare/kumo";
import { FilmSlateIcon, GitBranchIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

import { ChangeBadge } from "../../../../aula-cloud-client/src/changes.tsx";

import {
  Day,
  DraftName,
  EVENT,
  EventWords,
  Face,
  isLong,
  Long,
  Menu,
  Name,
  near,
  Play,
  Sentence,
  State,
  timeOf,
} from "./parts.tsx";
import { type Answer, chapters, comments, issues, type Place, type Said, type Span, type Talk } from "./talk.ts";

const SIDE = {
  before: { mark: "−", box: "bg-kumo-danger-tint", word: "bg-kumo-danger/20" },
  after: { mark: "+", box: "bg-kumo-success-tint", word: "bg-kumo-success/20" },
} as const;

function Side({
  side,
  name,
  spans,
}: {
  readonly side: keyof typeof SIDE;
  readonly name?: string | null | undefined;
  readonly spans: readonly Span[];
}) {
  const { mark, box, word } = SIDE[side];
  return (
    <div className={`flex gap-3 rounded-md px-3 py-2 ${box}`}>
      <span aria-hidden="true" className="w-2 flex-none">
        {mark}
      </span>
      <p className="m-0 min-w-0 flex-1 text-kumo-default">
        {name != null && (
          <Badge variant="outline" className="float-right ml-3 upto640:float-none upto640:mr-2 upto640:ml-0">
            {name}
          </Badge>
        )}
        {spans.map(({ text, changed }, at) =>
          changed ? (
            <mark key={at} className={`rounded-sm text-inherit ${word}`}>
              {text}
            </mark>
          ) : (
            <span key={at}>{text}</span>
          ),
        )}
      </p>
    </div>
  );
}

function SaidIn({ said }: { readonly said: Said }) {
  if (said.kind === "same") return <Sentence text={said.text} wide={320} phone={120} />;
  if (said.kind === "gone") return <Side side="before" spans={[{ text: said.text, changed: false }]} />;
  const { before, after, from, to } = said;
  const sides = (cut: (spans: readonly Span[]) => readonly Span[]) => (
    <div className="flex flex-col gap-1">
      <Side side="before" name={from} spans={cut(before)} />
      <Side side="after" name={to} spans={cut(after)} />
    </div>
  );
  const all = sides((spans) => spans);
  return isLong(before) || isLong(after) ? <Long short={sides(near)}>{all}</Long> : all;
}

function Quote({ place }: { readonly place: Place }) {
  const { title, project, said } = place;
  const time = timeOf(place);
  const changed = said != null && said.kind !== "same";
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-kumo-hairline bg-kumo-elevated p-4 upto640:p-3">
      {(title != null || changed) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {title != null && (
            <span className="flex max-w-full min-w-0 items-center gap-2">
              {time == null ? (
                <FilmSlateIcon size={16} aria-hidden="true" className="flex-none" />
              ) : (
                <Play time={time} title={title} />
              )}
              <span className="min-w-0 truncate font-medium text-kumo-default">{title}</span>
            </span>
          )}
          {project != null && <span className="min-w-0 truncate text-kumo-subtle">{project}</span>}
          {changed && (
            <span className={`flex items-center gap-1.5 ${title == null ? "" : "ml-auto upto640:ml-0"}`}>
              <ChangeBadge state={said.kind === "gone" ? "removed" : "changed"} />
              {said.kind === "gone" && <Badge variant="outline">{said.since}</Badge>}
            </span>
          )}
        </div>
      )}
      {said != null && <SaidIn said={said} />}
    </div>
  );
}

/** One step of the timeline. `close`: the next step is of the same person at the same time. */
const Node = ({
  icon,
  close,
  children,
}: {
  readonly icon: ReactNode;
  readonly close?: boolean | null | undefined;
  readonly children: ReactNode;
}) => (
  <li
    className={`relative grid grid-cols-[24px_minmax(0,1fr)] gap-x-3 ${close === true ? "pb-3" : "pb-6"} before:absolute before:top-0 before:bottom-0 before:left-3 before:w-px before:bg-kumo-line first:pt-5 last:pb-0 last:before:bottom-auto last:before:h-3 first:last:before:h-8`}
  >
    <span className="relative flex size-6 items-center justify-center bg-kumo-base">{icon}</span>
    {children}
  </li>
);

function Answered({ answer: { words, event } }: { readonly answer: Answer }) {
  const { Icon, colour } = EVENT[event?.kind ?? "closed"];
  return (
    <>
      {words != null && (
        <Node icon={<Face of={words} size={24} />} close={event != null}>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-h-6 min-w-0 items-center gap-2">
              <Name of={words} />
              <Day>{words.day}</Day>
            </div>
            <p className="m-0 whitespace-pre-wrap text-kumo-default">{words.text}</p>
          </div>
        </Node>
      )}
      {event != null && (
        <Node
          icon={
            <span className={`flex size-6 items-center justify-center rounded-full ring-1 ring-current/25 ${colour}`}>
              <Icon size={16} weight="bold" aria-hidden="true" />
            </span>
          }
        >
          <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <EventWords event={event} />
          </div>
        </Node>
      )}
    </>
  );
}

function Row({
  talk,
  whole,
}: {
  readonly talk: Talk;
  /** A row with no place is on the whole draft. */ readonly whole: boolean;
}) {
  const { text, day, revision, place, open, answers, draft } = talk;
  return (
    <article className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-3 wrap-anywhere">
      <Face of={talk} size={32} />
      <div className="flex min-h-8 min-w-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-x-2 upto640:flex-col upto640:items-start upto640:gap-y-1">
          <div className="flex max-w-full min-w-0 items-center gap-2">
            <Name of={talk} />
          </div>
          <div className="flex flex-none items-center gap-2">
            <Day>{day}</Day>
            {revision != null && <Badge variant="outline">{`Revision ${String(revision)}`}</Badge>}
          </div>
        </div>
        <span className="flex flex-none items-center gap-2 upto640:self-start">
          <State open={open} />
          <Menu talk={talk} />
        </span>
      </div>
      <div className="col-start-2 flex min-w-0 flex-col upto640:col-span-2 upto640:col-start-1">
        <p className="m-0 mt-1 max-w-[80ch] text-[16px] leading-6 whitespace-pre-wrap text-kumo-default upto640:mt-3">
          {text}
        </p>
        {place == null && whole && (
          <span className="mt-4 flex items-center gap-2 self-start rounded-lg border border-kumo-hairline bg-kumo-elevated px-3 py-2 font-medium text-kumo-default">
            <GitBranchIcon size={16} aria-hidden="true" />
            Whole draft
          </span>
        )}
        {place != null && (
          <div className="mt-4">
            <Quote place={place} />
          </div>
        )}
        {(answers.length > 0 || draft != null) && (
          <ol className={`m-0 list-none p-0 ${place == null && !whole ? "mt-2" : ""}`}>
            {answers.map((answer, at) => (
              <Answered key={at} answer={answer} />
            ))}
            {draft != null && (
              <Node icon={<GitBranchIcon size={16} aria-hidden="true" />}>
                <div className="flex min-h-6 min-w-0 items-center gap-2">
                  <span className="flex-none">Closes with</span>
                  <DraftName name={draft} />
                </div>
              </Node>
            )}
          </ol>
        )}
      </div>
    </article>
  );
}

const CARD = "p-6 upto640:p-4 upto640:py-5";

const Rows = ({ talks }: { readonly talks: readonly Talk[] }) => (
  <ul className="m-0 flex list-none flex-col gap-4 p-0">
    {talks.map((talk) => (
      <LayerCard key={talk.id} render={<li />} className={CARD}>
        <Row talk={talk} whole />
      </LayerCard>
    ))}
  </ul>
);

export const Timeline = () => (
  <>
    <Rows talks={comments} />
    <Rows talks={issues} />
    {chapters.map(({ heading, sentences }) => (
      <section key={heading} className="flex flex-col gap-3">
        <h3 className="m-0 text-[14px] font-semibold text-kumo-default">{heading}</h3>
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {sentences.map(({ time, talks }) => (
            <LayerCard key={talks[0]?.id} render={<li />} className={`flex gap-4 upto640:flex-col ${CARD}`}>
              {time != null && (
                <div className="w-18 flex-none pt-0.5">
                  <Play time={time} />
                </div>
              )}
              <ul className="m-0 min-w-0 flex-1 list-none p-0">
                {talks.map((talk) => (
                  <li key={talk.id} className="border-t border-kumo-line py-6 first:border-t-0 first:pt-0 last:pb-0">
                    <Row talk={talk} whole={false} />
                  </li>
                ))}
              </ul>
            </LayerCard>
          ))}
        </ul>
      </section>
    ))}
  </>
);
