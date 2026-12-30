// The small parts that the two designs share: who, the play link, the state, a long sentence and the menu.
import { Badge, Button, DropdownMenu } from "@cloudflare/kumo";
import {
  ArrowCounterClockwiseIcon,
  CaretDownIcon,
  CaretUpIcon,
  CheckCircleIcon,
  CircleIcon,
  PlayIcon,
  RobotIcon,
  RocketLaunchIcon,
} from "@phosphor-icons/react";
import { clockOf } from "aula-ui/clock";
import { type ReactNode, useState } from "react";

import { AvatarView } from "../../../../aula-cloud-client/src/kumo/artifacts/artifacts-commits.tsx";
import { MoreMenu } from "../../../../aula-cloud-client/src/more-menu.tsx";
import { PageButton } from "../../../../aula-cloud-client/src/page-button.tsx";
import { storyCapabilities } from "../inertia.tsx";

import type { Event, Place, Span, Talk, Words } from "./talk.ts";

/** The letter of a person in a circle, as in the top bar. An agent is a square with a robot. */
export function Face({ of: { person, agent }, size }: { readonly of: Words; readonly size: number }) {
  if (agent === true)
    return (
      <span
        aria-hidden="true"
        className="inline-flex flex-none items-center justify-center rounded-md bg-kumo-tint text-kumo-default ring-1 ring-kumo-line"
        style={{ width: size, height: size }}
      >
        <RobotIcon size={Math.round(size * 0.62)} />
      </span>
    );
  return (
    <AvatarView
      person={{ name: person, email: person }}
      author={{ name: person, agent: false }}
      size={size}
      className="rounded-full"
    />
  );
}

/** The name of a person: what is before the @ is strong. */
export function Name({ of: { person, agent } }: { readonly of: Words }) {
  const at = person.indexOf("@");
  return (
    <>
      <span className="block min-w-0 truncate" title={person}>
        <span className="font-semibold text-kumo-default">{person.slice(0, at)}</span>
        <span className="text-kumo-subtle">{person.slice(at)}</span>
      </span>
      {agent === true && (
        <Badge variant="secondary" className="flex-none">
          Agent
        </Badge>
      )}
    </>
  );
}

export const Day = ({ children }: { readonly children: string }) => (
  <time className="flex-none text-kumo-subtle">{children}</time>
);

export function State({ open }: { readonly open: boolean }) {
  return open ? (
    <Badge variant="info" className="flex-none" icon={<CircleIcon weight="bold" aria-hidden="true" />}>
      Open
    </Badge>
  ) : (
    <Badge variant="success" className="flex-none" icon={<CheckCircleIcon weight="fill" aria-hidden="true" />}>
      Closed
    </Badge>
  );
}

export function Menu({ talk: { what, person, open } }: { readonly talk: Talk }) {
  const items = what === "issue" ? ["Ask agent", "Close"] : open ? ["Answer", "Ask agent", "Close"] : ["Open again"];
  return (
    <span className="-my-1 -mr-2 flex">
      <MoreMenu name={`the ${what} of ${person}`}>
        {items.map((item) => (
          <DropdownMenu.Item key={item}>{item}</DropdownMenu.Item>
        ))}
      </MoreMenu>
    </span>
  );
}

/** The time with a play icon: a link to the video, or the button that moves the video above the list. */
export function Play({ time, title }: { readonly time: string; readonly title?: string | null | undefined }) {
  const look = {
    variant: "secondary",
    size: "sm",
    icon: <PlayIcon weight="fill" aria-hidden="true" className="text-accent" />,
    className: "flex-none tabular-nums pointer-coarse:h-10",
  } as const;
  return title == null ? (
    <Button {...look} aria-label={`Go to ${time}`}>
      {time}
    </Button>
  ) : (
    <PageButton
      {...look}
      capabilities={storyCapabilities}
      href="/acme/v/bank?at=insured-line.4"
      aria-label={`Play ${title} at ${time}`}
    >
      {time}
    </PageButton>
  );
}
export const timeOf = ({ seconds }: Place): string | null | undefined => (seconds == null ? null : clockOf(seconds));

/** A button that shows all of a text that `short` cuts. `phone`: only a phone cuts it. */
export function Long({
  phone,
  short,
  children,
}: {
  readonly phone?: boolean | null | undefined;
  readonly short: ReactNode;
  readonly children: ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      {all ? children : short}
      <Button
        variant="ghost"
        size="xs"
        icon={all ? <CaretUpIcon aria-hidden="true" /> : <CaretDownIcon aria-hidden="true" />}
        className={`-ml-1.5 self-start pointer-coarse:h-10 ${phone === true ? "hidden upto640:inline-flex" : ""}`}
        aria-expanded={all}
        onClick={() => setAll(!all)}
      >
        {all ? "Show less" : "Show all"}
      </Button>
    </>
  );
}

/** A sentence of the video. After three lines it is cut: `wide` and `phone` are the letters that have place there. */
export function Sentence({
  text,
  wide,
  phone,
}: {
  readonly text: string;
  readonly wide: number;
  readonly phone: number;
}) {
  const all = <p className="m-0 text-kumo-default">{text}</p>;
  if (text.length <= Math.min(wide, phone)) return all;
  const onlyPhone = text.length <= wide;
  const cut = onlyPhone ? "upto640:line-clamp-3" : "line-clamp-3";
  return (
    <Long phone={onlyPhone} short={<p className={`m-0 text-kumo-default ${cut}`}>{text}</p>}>
      {all}
    </Long>
  );
}

const NEAR = 48;
/** The words next to a change: a long part that did not change is cut. */
export const near = (spans: readonly Span[]): readonly Span[] =>
  spans.map(({ text, changed }, at) => {
    if (changed || text.length <= NEAR * 2) return { text, changed };
    const first = at === 0 ? "" : text.slice(0, text.lastIndexOf(" ", NEAR));
    const last = at === spans.length - 1 ? "" : text.slice(text.indexOf(" ", text.length - NEAR) + 1);
    return { text: `${first}… ${last}`, changed };
  });
export const isLong = (spans: readonly Span[]): boolean => near(spans).some(({ text }, at) => text !== spans[at]?.text);

/** What an answer did to the comment. */
export const EVENT = {
  closed: { Icon: CheckCircleIcon, colour: "bg-kumo-success-tint text-kumo-success" },
  opened: { Icon: ArrowCounterClockwiseIcon, colour: "bg-kumo-info-tint text-kumo-info" },
  published: { Icon: RocketLaunchIcon, colour: "bg-kumo-success-tint text-kumo-success" },
} as const;

export function EventWords({ event }: { readonly event: Event }) {
  if (event.kind === "opened") return <span className="font-medium text-kumo-default">Opened again</span>;
  const strong = <span className="flex-none font-medium text-kumo-default">Closed</span>;
  if (event.kind === "closed")
    return (
      <>
        {strong}
        {event.revision != null && <Badge variant="outline">{`Revision ${String(event.revision)}`}</Badge>}
      </>
    );
  return (
    <>
      {strong}
      <Badge variant="outline">{`Version ${String(event.version)}`}</Badge>
      <DraftName name={event.draft} />
      <Day>{event.day}</Day>
    </>
  );
}

export const DraftName = ({ name }: { readonly name: string }) => (
  <a href="/acme/draft" className="min-w-0 truncate text-kumo-link underline-offset-2 hover:underline">
    {name}
  </a>
);
