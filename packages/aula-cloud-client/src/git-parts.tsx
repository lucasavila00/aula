// The state of a run, a commit and a branch: one form on each page, and each opens its own page.
import type { Capabilities } from "@beff/diy";
import { Badge, Link, Loader } from "@cloudflare/kumo";
import {
  CheckCircleIcon,
  CircleDashedIcon,
  ClockIcon,
  GitBranchIcon,
  GitCommitIcon,
  type Icon,
  ProhibitIcon,
  StopCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { InertiaLink } from "aula-inertia/react";

import { Marked } from "./marked.tsx";
import type { CloudInertiaCapability } from "./capabilities.ts";
import type { Check, RunRow, RunState } from "./generated/contract.ts";
import { ordinal, plural } from "./page-texts.ts";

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
  refused: { icon: ProhibitIcon, weight: "bold", color: "text-kumo-subtle" },
};

/** What a state says more: the place in the queue of a run that waits, or how much of the work of a run is done. */
interface Progress {
  readonly place?: number | null | undefined;
  readonly percent?: number | null | undefined;
}

/** A word for each state. */
type Words = { readonly [Name in RunState | "none"]: string };

/** The words of code mode: a run, or the build of a commit. */
const RUN_WORDS: Words = {
  none: "No build",
  queued: "Queued",
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  stopped: "Stopped",
  refused: "Refused",
};

/** The words for a person with code mode off: the videos of a draft, or the file of a download. */
export const READY_WORDS: Words = {
  none: "Not ready",
  queued: "Waiting",
  running: "Preparing",
  passed: "Ready",
  failed: "Failed",
  stopped: "Stopped",
  refused: "Not ready",
};

const textOf = (words: Words, state: RunState | "none", { place, percent }: Progress): string => {
  if (place != null) return `${words[state]}, ${ordinal(place)}`;
  return percent == null ? words[state] : `${words[state]}, ${String(percent)}%`;
};

/** The state of a run in words: `Queued, 2nd`, or `Running, 40%`. */
export const stateText = (state: RunState | "none", progress: Progress): string => textOf(RUN_WORDS, state, progress);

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
export function WarningBadge({ count }: { readonly count: number }) {
  return <Badge variant="warning">{plural(count, "warning", "warnings")}</Badge>;
}

/** A state: its icon and its word of `words`. With `run`, it is a link to the page of the run. */
export function StateLabel({
  capabilities,
  words,
  state,
  place,
  percent,
  title,
  run,
  word,
  size,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly words: Words;
  readonly state: RunState | "none";
  readonly title?: string | null | undefined;
  readonly run?: Pick<RunRow, "org" | "address" | "run"> | null | undefined;
  readonly word?: Word | null | undefined;
  /** The size of the icon in pixels. Null: 16. */
  readonly size?: number | null | undefined;
} & Progress) {
  const text = textOf(words, state, { place, percent });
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
      onClick={(event) => event.stopPropagation()}
    >
      {look}
    </InertiaLink>
  );
}

/** The state of a run in code mode: its icon and its word, and the number of its warnings. */
export function RunStateLabel({
  capabilities,
  org,
  address,
  run,
  link,
  word,
  size,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  /** Null: the commit has no build. */
  readonly run: (Pick<RunRow, "run" | "state"> & Progress & Partial<Pick<RunRow, "warningCount">>) | null | undefined;
  /** Whether a click opens the run. Not on the page of the run. */
  readonly link: boolean;
  readonly word?: Word | null | undefined;
  /** As in `StateLabel`. */
  readonly size?: number | null | undefined;
}) {
  const state = run?.state ?? "none";
  const text = stateText(state, run ?? {});
  const warnings = run?.warningCount ?? 0;
  const part = (
    <StateLabel
      capabilities={capabilities}
      words={RUN_WORDS}
      state={state}
      place={run?.place}
      percent={run?.percent}
      title={run == null ? text : `Run ${String(run.run)}: ${text}`}
      run={run == null || !link ? null : { org, address, run: run.run }}
      word={word}
      size={size}
    />
  );
  if (warnings === 0 || word != null) return part;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {part}
      <WarningBadge count={warnings} />
    </span>
  );
}

/** `Run 456`, with the link to its page. */
export function RunLink({
  capabilities,
  run: { org, address, run },
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Pick<RunRow, "org" | "address" | "run">;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <Link
      variant="plain"
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/{org}/projects/{address}/runs/{run}"
          params={{ org, address, run }}
          onClick={(event) => event.stopPropagation()}
        />
      }
    >
      <Marked text={`Run ${String(run)}`} words={words} />
    </Link>
  );
}

/** A commit: its icon and its short hash. */
export function CommitRef({
  capabilities,
  org,
  address,
  commit,
  link,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly commit: string;
  /** False on the page of the commit: a click does nothing. */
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
    <Link
      variant="plain"
      className={box}
      title={commit}
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/{org}/projects/{address}/commit/{commit}"
          params={{ org, address, commit }}
          onClick={(event) => event.stopPropagation()}
        />
      }
    >
      {look}
    </Link>
  );
}

/** A branch: its icon and its name. It opens the draft, or the project for `main`. */
export function BranchRef({
  capabilities,
  org,
  address,
  branch,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly branch: string;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  const link =
    branch === "main"
      ? ({ to: "/{org}/projects/{address}", params: { org, address } } as const)
      : ({ to: "/{org}/projects/{address}/drafts/{...branch}", params: { org, address, branch } } as const);
  return (
    <Link
      variant="plain"
      render={<InertiaLink capabilities={capabilities} {...link} onClick={(event) => event.stopPropagation()} />}
      className="inline-flex h-5 max-w-80 min-w-0 items-center gap-1 rounded-md bg-kumo-info-tint px-1.5 align-middle font-mono text-[13px] upto640:max-w-full"
      title={branch}
    >
      <GitBranchIcon size={14} aria-hidden="true" className="flex-none" />
      <span className="truncate">
        <Marked text={branch} words={words} />
      </span>
    </Link>
  );
}
