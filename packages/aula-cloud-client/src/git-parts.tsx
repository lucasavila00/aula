// The state of a build, a commit and a branch: one form on each page, and each opens its own page.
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

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { BuildRow, BuildState } from "./generated/contract.ts";
import { ordinal, plural } from "./page-texts.ts";

type Look = {
  readonly word: string;
  /** The color of the icon. */
  readonly color: string;
  /** None: the build runs, and its icon is the `Loader` of Kumo. */
  readonly icon?: Icon | null | undefined;
  readonly weight?: "fill" | "bold" | null | undefined;
};

/** The word and the icon of each state. */
const LOOKS: { readonly [Name in BuildState | "none"]: Look } = {
  none: { word: "No build", icon: CircleDashedIcon, color: "text-kumo-subtle" },
  queued: { word: "Queued", icon: ClockIcon, color: "text-kumo-warning" },
  running: { word: "Running", color: "text-kumo-warning" },
  passed: { word: "Passed", icon: CheckCircleIcon, weight: "fill", color: "text-kumo-success" },
  failed: { word: "Failed", icon: XCircleIcon, weight: "fill", color: "text-kumo-danger" },
  stopped: { word: "Stopped", icon: StopCircleIcon, weight: "fill", color: "text-kumo-subtle" },
  refused: { word: "Refused", icon: ProhibitIcon, weight: "bold", color: "text-kumo-subtle" },
};

/** The word of a state of a build, and the place in the queue of a build that waits. */
export const stateText = (state: BuildState | "none", place: number | null | undefined): string =>
  place == null ? LOOKS[state].word : `${LOOKS[state].word}, ${ordinal(place)}`;

/** The icon of a state of a build, or of an MP4 file. */
export function StateIcon({
  state,
  size,
}: {
  readonly state: BuildState | "none";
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

/** How a list has the state: the word is beside the icon but not on a phone, or it is only the label of the icon. Then
 * the warnings are not beside the state. */
type Word = "wide" | "label";

/** The number of the warnings of a build. */
export function WarningBadge({ count }: { readonly count: number }) {
  return <Badge variant="warning">{plural(count, "warning", "warnings")}</Badge>;
}

/** The state of a build: its icon and its word, and the number of its warnings. */
export function BuildStateLabel({
  capabilities,
  space,
  address,
  build,
  link,
  word,
  size,
  place,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  /** Null: the commit has no build. */
  readonly build: Pick<BuildRow, "commit" | "n" | "state" | "warningCount"> | null | undefined;
  /** Whether a click opens the build. Not on the page of the build. */
  readonly link: boolean;
  readonly word?: Word | null | undefined;
  /** The size of the icon in pixels. Null: 16. */
  readonly size?: number | null | undefined;
  /** The place of a build that waits, as `Queued, 2nd`. Only in code mode. */
  readonly place?: number | null | undefined;
}) {
  const state = build?.state ?? "none";
  const text = stateText(state, place);
  const warnings = build?.warningCount ?? 0;
  const box = "group inline-flex flex-none align-middle items-center gap-1.5 whitespace-nowrap text-kumo-default";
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
  const part =
    build == null || !link ? (
      <span className={box} title={text}>
        {look}
      </span>
    ) : (
      <InertiaLink
        capabilities={capabilities}
        to="/{space}/projects/{address}/builds/{commit}/{n}"
        params={{ space, address, commit: build.commit, n: build.n }}
        className={box}
        title={text}
        onClick={(event) => event.stopPropagation()}
      >
        {look}
      </InertiaLink>
    );
  if (warnings === 0 || word != null) return part;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {part}
      <WarningBadge count={warnings} />
    </span>
  );
}

/** A commit: its icon and its short hash. */
export function CommitRef({
  capabilities,
  space,
  address,
  commit,
  link,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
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
          to="/{space}/projects/{address}/commit/{commit}"
          params={{ space, address, commit }}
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
  space,
  address,
  branch,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  readonly branch: string;
}) {
  const link =
    branch === "main"
      ? ({ to: "/{space}/projects/{address}", params: { space, address } } as const)
      : ({ to: "/{space}/projects/{address}/drafts/{...branch}", params: { space, address, branch } } as const);
  return (
    <Link
      variant="plain"
      render={<InertiaLink capabilities={capabilities} {...link} onClick={(event) => event.stopPropagation()} />}
      className="inline-flex h-5 max-w-80 min-w-0 items-center gap-1 rounded-md bg-kumo-info-tint px-1.5 align-middle font-mono text-[13px] upto640:max-w-full"
      title={branch}
    >
      <GitBranchIcon size={14} aria-hidden="true" className="flex-none" />
      <span className="truncate">{branch}</span>
    </Link>
  );
}
