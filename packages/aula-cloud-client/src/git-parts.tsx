// The state of a run, a commit and a branch: one form on each page, and each opens its own page.
import type { Capabilities } from "@beff/diy";
import { Badge, Loader } from "@cloudflare/kumo";
import {
  CheckCircleIcon,
  CircleDashedIcon,
  ClockIcon,
  GitBranchIcon,
  GitCommitIcon,
  type Icon,
  StopCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { InertiaLink } from "aula-inertia/react";
import { counted } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";

import { Marked } from "./marked.tsx";
import type { CloudInertiaCapability } from "./capabilities.ts";
import type { Check, RunRow, RunState } from "./generated/contract.ts";
import { PageLink } from "./page-link.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

type Look = {
  /** The color of the icon. */
  readonly color: string;
  /** None: it runs, and its icon is the `Loader` of Kumo. */
  readonly icon?: Icon | null | undefined;
  readonly weight?: "fill" | "bold" | null | undefined;
};

/** The icon of each state. */
const LOOKS: { readonly [Name in RunState | "none"]: Look } = {
  none: { icon: CircleDashedIcon, color: "text-kumo-subtle" },
  queued: { icon: ClockIcon, color: "text-kumo-warning" },
  running: { color: "text-kumo-warning" },
  passed: { icon: CheckCircleIcon, weight: "fill", color: "text-kumo-success" },
  failed: { icon: XCircleIcon, weight: "fill", color: "text-kumo-danger" },
  stopped: { icon: StopCircleIcon, weight: "fill", color: "text-kumo-subtle" },
};

/** What a state says more: the place in the queue of a run that waits, or how much of the work of a run is done. */
interface Progress {
  readonly place?: number | null | undefined;
  readonly percent?: number | null | undefined;
}

/** A word for each state: `runs` of `states` in code mode, and `videos` for the videos of a draft or the file of a download. */
type Words = CloudStrings["states"]["runs"];

const textOf = (
  { language, states: { places, percent: ofPercent } }: CloudStrings,
  words: Words,
  state: RunState | "none",
  { place, percent }: Progress,
): string => {
  if (place != null) {
    const form = new Intl.PluralRules(language, { type: "ordinal" }).select(place);
    return fill(places[form] ?? places.other, { state: words[state], place });
  }
  return percent == null ? words[state] : fill(ofPercent, { state: words[state], percent });
};

/** The state of a run in words: `Queued, 2nd`, or `Running, 40%`. */
export const stateText = (strings: CloudStrings, state: RunState | "none", progress: Progress): string =>
  textOf(strings, strings.states.runs, state, progress);

/** The icon of a state of a run. */
export function StateIcon({
  state,
  size,
}: {
  readonly state: RunState | "none";
  /** In pixels. */
  readonly size: number;
}) {
  const { icon: Icon, weight, color } = LOOKS[state];
  return (
    <span aria-hidden="true" className={`inline-flex flex-none ${color}`}>
      {Icon == null ? <Loader size={size} /> : <Icon size={size} weight={weight ?? "regular"} />}
    </span>
  );
}

/** The run of the build of a commit, on a page of code mode. */
export const runOfCheck = (check: Check | null | undefined) =>
  check?.detail == null ? null : { ...check.detail, state: check.state };

/** How a list has the state: the word is beside the icon but not on a phone, or it is only the label of the icon. Then
 * the warnings are not beside the state. */
type Word = "wide" | "label";

/** The number of the warnings of a run. */
export function WarningBadge({ strings, count }: { readonly strings: CloudStrings; readonly count: number }) {
  return <Badge variant="warning">{counted(strings.states.warnings, count, strings)}</Badge>;
}

/** A state: its icon and its word of `words`. With `run`, it is a link to the page of the run. */
export function StateLabel({
  capabilities,
  strings,
  words,
  state,
  place,
  percent,
  title,
  run,
  word,
  size,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly words: Words;
  readonly state: RunState | "none";
  readonly title?: string | null | undefined;
  readonly run?: Pick<RunRow, "org" | "address" | "run"> | null | undefined;
  readonly word?: Word | null | undefined;
  /** The size of the icon in pixels. Null: 16. */
  readonly size?: number | null | undefined;
} & Progress) {
  const text = textOf(strings, words, state, { place, percent });
  const box = {
    className:
      "group inline-flex flex-none align-middle items-center gap-1.5 whitespace-nowrap text-kumo-default tabular-nums",
    ...(title == null ? {} : { title }),
  };
  const look = (
    <>
      <StateIcon state={state} size={size ?? 16} />
      <span
        className={
          word === "label" ? "sr-only" : `group-[a]:group-hover:underline ${word === "wide" ? "upto640:sr-only" : ""}`
        }
      >
        {/* The space keeps the hidden word apart from the text after it. */}
        {word === "label" ? `${text} ` : text}
      </span>
    </>
  );
  if (run == null) return <span {...box}>{look}</span>;
  return (
    <InertiaLink
      capabilities={capabilities}
      to="/{org}/projects/{address}/runs/{run}"
      params={{ org: run.org, address: run.address, run: run.run }}
      {...box}
    >
      {look}
    </InertiaLink>
  );
}

/** The state of a run in code mode: its icon and its word, and the number of its warnings. */
export function RunStateLabel({
  capabilities,
  strings,
  org,
  address,
  run,
  link,
  word,
  size,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  /** Null: the commit has no build. */
  readonly run: (Pick<RunRow, "run" | "state"> & Progress & Partial<Pick<RunRow, "warningCount">>) | null | undefined;
  /** Whether it is a link to the run. Not on the page of the run, and not in a row that opens the run. */
  readonly link: boolean;
  readonly word?: Word | null | undefined;
  /** As in `StateLabel`. */
  readonly size?: number | null | undefined;
}) {
  const state = run?.state ?? "none";
  const text = stateText(strings, state, run ?? {});
  const warnings = run?.warningCount ?? 0;
  const part = (
    <StateLabel
      capabilities={capabilities}
      strings={strings}
      words={strings.states.runs}
      state={state}
      place={run?.place}
      percent={run?.percent}
      title={run == null ? text : fill(strings.states.runIs, { run: run.run, state: text })}
      run={run == null || !link ? null : { org, address, run: run.run }}
      word={word}
      size={size}
    />
  );
  if (warnings === 0 || word != null) return part;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {part}
      <WarningBadge strings={strings} count={warnings} />
    </span>
  );
}

/** `Run 456`, with the link to its page. */
export function RunLink({
  capabilities,
  strings,
  run: { org, address, run },
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Pick<RunRow, "org" | "address" | "run">;
}) {
  return (
    <PageLink capabilities={capabilities} to="/{org}/projects/{address}/runs/{run}" params={{ org, address, run }}>
      {fill(strings.states.run, { run })}
    </PageLink>
  );
}

/** A commit: its icon and its short hash. */
export function CommitRef({
  capabilities,
  org,
  address,
  branch,
  commit,
  link,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  /** The draft of the page of the commit, or `main`. */
  readonly branch: string;
  readonly commit: string;
  /** False on the page of the commit, and in a row that opens the commit. */
  readonly link?: boolean | null | undefined;
}) {
  const box = "inline-flex flex-none items-center gap-1 align-middle font-mono text-[13px] whitespace-nowrap";
  const look = (
    <>
      <GitCommitIcon size={16} aria-hidden="true" className="flex-none text-kumo-subtle" />
      {commit.slice(0, 7)}
    </>
  );
  if (link === false) {
    return (
      <span className={box} title={commit}>
        {look}
      </span>
    );
  }
  return (
    <PageLink
      capabilities={capabilities}
      to="/{org}/projects/{address}/commits/{...branch}/{commit}"
      params={{ org, address, branch, commit }}
      className={box}
      title={commit}
    >
      {look}
    </PageLink>
  );
}

/** A branch: its icon and its name. It opens the draft, or the project for `main`. */
export function BranchRef({
  capabilities,
  org,
  address,
  branch,
  words,
  link,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly branch: string;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
  /** False in a row that opens the draft. */
  readonly link?: boolean | null | undefined;
}) {
  const box =
    "inline-flex h-5 max-w-80 min-w-0 items-center gap-1 rounded-md bg-kumo-info-tint px-1.5 align-middle font-mono text-[13px] upto640:max-w-full";
  const look = (
    <>
      <GitBranchIcon size={14} aria-hidden="true" className="flex-none" />
      <span className="truncate">
        <Marked text={branch} words={words} />
      </span>
    </>
  );
  if (link === false) {
    return (
      <span className={box} title={branch}>
        {look}
      </span>
    );
  }
  const page =
    branch === "main"
      ? ({ to: "/{org}/projects/{address}", params: { org, address } } as const)
      : ({ to: "/{org}/projects/{address}/drafts/{...branch}", params: { org, address, branch } } as const);
  return (
    <PageLink capabilities={capabilities} {...page} className={box} title={branch}>
      {look}
    </PageLink>
  );
}
