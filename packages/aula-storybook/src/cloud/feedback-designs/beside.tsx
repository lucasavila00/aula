// Design B: each comment is a card with two parts. At the left is the place in the video, and at the right what the people say.
import { Badge, LayerCard } from "@cloudflare/kumo";
import { FilmSlateIcon, GitBranchIcon, QuotesIcon } from "@phosphor-icons/react";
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

/** The old and the new sentence as one text: a removed word has a line through it, and an added one is after it. */
function Merged({ before, after }: { readonly before: readonly Span[]; readonly after: readonly Span[] }) {
  // The parts that did not change are the same in the two, and in the same order.
  const parts = [...before];
  const added = after.map((span, at) => ({ ...span, at })).filter(({ changed }) => changed);
  return (
    <p className="m-0 text-kumo-default">
      {parts.map(({ text, changed }, at) =>
        changed ? (
          <span key={at}>
            <del className="rounded-sm bg-kumo-danger/20 decoration-1">{text}</del>{" "}
            <ins className="rounded-sm bg-kumo-success/20 no-underline">{added.find((one) => one.at === at)?.text}</ins>
          </span>
        ) : (
          <span key={at}>{text}</span>
        ),
      )}
    </p>
  );
}

function SaidIn({ said }: { readonly said: Said }) {
  if (said.kind === "same") return <Sentence text={said.text} wide={100} phone={120} />;
  if (said.kind === "gone")
    return <p className="m-0 rounded-md bg-kumo-danger-tint px-2 py-1.5 text-kumo-default">{said.text}</p>;
  const { before, after } = said;
  const all = <Merged before={before} after={after} />;
  return isLong(before) || isLong(after) ? (
    <Long short={<Merged before={near(before)} after={near(after)} />}>{all}</Long>
  ) : (
    all
  );
}

function Changed({ said }: { readonly said: Said }) {
  if (said.kind === "same") return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <ChangeBadge state={said.kind === "gone" ? "removed" : "changed"} />
      <Badge variant="outline">{said.kind === "gone" ? said.since : said.to}</Badge>
    </span>
  );
}

function Quote({ said }: { readonly said: Said }) {
  if (said.kind === "gone") return <SaidIn said={said} />;
  return (
    <div className="flex gap-2">
      <QuotesIcon size={16} weight="fill" aria-hidden="true" className="mt-0.5 flex-none text-kumo-subtle" />
      <div className="flex min-w-0 flex-col gap-1">
        <SaidIn said={said} />
      </div>
    </div>
  );
}

const PANEL = "flex flex-col gap-3 bg-kumo-elevated p-5 upto640:p-4";

function Scene({ place }: { readonly place: Place | null | undefined }) {
  if (place == null)
    return (
      <div className="border-b border-kumo-hairline bg-kumo-elevated px-5 py-3 upto640:px-4">
        <span className="flex items-center gap-2 font-medium text-kumo-default">
          <GitBranchIcon size={16} aria-hidden="true" />
          Whole draft
        </span>
      </div>
    );
  const { title, project, said } = place;
  const time = timeOf(place);
  return (
    <div className={PANEL}>
      <div className="flex min-w-0 flex-col items-start gap-2 upto640:flex-row upto640:items-center">
        {time == null ? (
          <FilmSlateIcon size={20} aria-hidden="true" className="flex-none" />
        ) : (
          <Play time={time} title={title ?? ""} />
        )}
        <span className="max-w-full min-w-0 font-semibold text-kumo-default">{title}</span>
      </div>
      {project != null && <span className="truncate text-kumo-subtle">{project}</span>}
      {said != null && <Changed said={said} />}
      {said != null && <Quote said={said} />}
    </div>
  );
}

const EventLine = ({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode }) => (
  <div className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-x-3">
    <span className="flex size-6 items-center justify-center">{icon}</span>
    <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{children}</div>
  </div>
);

function Answered({ answer: { words, event } }: { readonly answer: Answer }) {
  const { Icon, colour } = EVENT[event?.kind ?? "closed"];
  return (
    <li>
      {words != null && (
        <div className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-3">
          <Face of={words} size={24} />
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-h-6 min-w-0 items-center gap-2">
              <Name of={words} />
              <Day>{words.day}</Day>
            </div>
            <p className="m-0 whitespace-pre-wrap text-kumo-default">{words.text}</p>
          </div>
        </div>
      )}
      {event != null && (
        <div className={words == null ? "" : "mt-3"}>
          <EventLine
            icon={
              <span
                className={`flex size-6 flex-none items-center justify-center rounded-full ring-1 ring-current/25 ${colour}`}
              >
                <Icon size={16} weight="bold" aria-hidden="true" />
              </span>
            }
          >
            <EventWords event={event} />
          </EventLine>
        </div>
      )}
    </li>
  );
}

function Speech({ talk }: { readonly talk: Talk }) {
  const { text, day, revision, open, answers, draft } = talk;
  return (
    <article className="flex min-w-0 flex-col wrap-anywhere">
      <div className="flex min-h-8 min-w-0 items-center gap-2">
        <Face of={talk} size={32} />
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
      <p className="m-0 mt-3 text-[16px] leading-6 whitespace-pre-wrap text-kumo-default">{text}</p>
      {answers.length > 0 && (
        <ol className="m-0 mt-5 flex list-none flex-col gap-5 border-t border-kumo-hairline p-0 pt-5">
          {answers.map((answer, at) => (
            <Answered key={at} answer={answer} />
          ))}
        </ol>
      )}
      {draft != null && (
        <div className="mt-5 border-t border-kumo-hairline pt-5">
          <EventLine icon={<GitBranchIcon size={16} aria-hidden="true" className="flex-none" />}>
            <span className="flex-none">Closes with</span>
            <DraftName name={draft} />
          </EventLine>
        </div>
      )}
    </article>
  );
}

const Rows = ({ talks }: { readonly talks: readonly Talk[] }) => (
  <ul className="m-0 flex list-none flex-col gap-5 p-0">
    {talks.map((talk) => (
      <LayerCard key={talk.id} render={<li />}>
        <div className={`grid upto640:grid-cols-1 ${talk.place == null ? "" : "grid-cols-[288px_minmax(0,1fr)]"}`}>
          <Scene place={talk.place} />
          <div className="min-w-0 p-5 upto640:p-4">
            <Speech talk={talk} />
          </div>
        </div>
      </LayerCard>
    ))}
  </ul>
);

export const Beside = () => (
  <>
    <Rows talks={comments} />
    <Rows talks={issues} />
    {chapters.map(({ heading, sentences }) => (
      <section key={heading} className="flex flex-col gap-3">
        <h3 className="m-0 text-[14px] font-semibold text-kumo-default">{heading}</h3>
        <ul className="m-0 flex list-none flex-col gap-5 p-0">
          {sentences.map(({ time, talks }) => {
            const said = talks[0]?.place?.said;
            return (
              <LayerCard key={talks[0]?.id} render={<li />}>
                <div
                  className={`grid upto640:grid-cols-1 ${said == null ? "grid-cols-[112px_minmax(0,1fr)]" : "grid-cols-[288px_minmax(0,1fr)]"}`}
                >
                  <div className={PANEL}>
                    {time != null && (
                      <span>
                        <Play time={time} />
                      </span>
                    )}
                    {said != null && <Changed said={said} />}
                    {said != null && <Quote said={said} />}
                  </div>
                  <ul className="m-0 min-w-0 list-none p-0">
                    {talks.map((talk) => (
                      <li key={talk.id} className="border-b border-kumo-hairline p-5 last:border-b-0 upto640:p-4">
                        <Speech talk={talk} />
                      </li>
                    ))}
                  </ul>
                </div>
              </LayerCard>
            );
          })}
        </ul>
      </section>
    ))}
  </>
);
