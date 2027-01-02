// The lists of the runs, and the queue. The run of a build and the run of a download have the same row.
import type { Capabilities } from "@beff/diy";
import { Empty, LayerCard, Table, Text } from "@cloudflare/kumo";
import { ClockIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { countText, durationText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";
import type { ReactNode } from "react";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { QueuedRun, RunRow, RunsProps, Right } from "./generated/contract.ts";
import { BranchRef, RunStateLabel, StateIcon, stateText, WarningBadge } from "./git-parts.tsx";
import { LinkRow, RowLink, RowPart } from "./link-row.tsx";
import { LocalTime } from "./local-time.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { Marked } from "./marked.tsx";
import { PageAfterControls } from "./page-controls.tsx";
import { actorOf } from "./page-texts.ts";
import { ReloadPage } from "./reload-page.tsx";
import { makesText, notPassedText } from "./run-texts.ts";
import { RunMenu } from "./run-actions.tsx";
import { matches } from "./search.ts";
import { PageLink } from "./page-link.tsx";
import type { ListSearch, useServerList } from "./use-list-search.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

type TableCapability = CloudInertiaCapability | CalendarCapability;

/** How long a run took, or runs or waits until now. */
export function RunTime({
  strings,
  run: { place, milliseconds },
}: {
  readonly strings: CloudStrings;
  readonly run: Pick<RunRow, "place" | "milliseconds">;
}) {
  if (milliseconds == null) return null;
  return (
    <span className="flex items-center gap-1 tabular-nums">
      <ClockIcon size={14} aria-hidden="true" className="flex-none" />
      <span className={place == null ? "sr-only" : ""}>
        {place == null ? strings.runs.duration : strings.runs.waits}
      </span>
      {durationText(milliseconds, strings)}
    </span>
  );
}

/** What a run makes, with the link to it: `Build 122 · Say the price of an old bond`. */
export function RunTask({
  capabilities,
  strings,
  run: { makes, id, href },
  words,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Pick<RunRow, "makes" | "id" | "href">;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <span className="text-kumo-default">
      <RowPart inText>
        <PageLink capabilities={capabilities} href={href}>
          <Marked text={fill(strings.runs[makes.kind], { id })} words={words} />
        </PageLink>
      </RowPart>
      {" · "}
      <Marked text={makesText(strings, makes)} words={words} />
    </span>
  );
}

/** The state in full, on a phone: the column has only its icon. */
function StateOnPhone({
  strings,
  run,
}: {
  readonly strings: CloudStrings;
  readonly run: Pick<RunRow, "state" | "place"> & Partial<Pick<RunRow, "percent">>;
}) {
  return run.place == null && run.percent == null ? null : (
    <span aria-hidden="true" className="hidden upto640:inline">
      {stateText(strings, run.state, run)}
    </span>
  );
}

/** What a list has the runs of. A list of all the projects has the column Project. A list of a branch has no column
 * Branch, and that of a build does not name the build again. */
type Scope = "all" | "project" | "branch" | "build";

const hasBranch = (scope: Scope): boolean => scope === "all" || scope === "project";

/** One run. On a phone, its project, branch, start and duration are under its name. */
function RunItem({
  capabilities,
  strings,
  run,
  scope,
  words,
  menu,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<TableCapability>;
  readonly run: RunRow;
  readonly scope: Scope;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
  /** The menu of a run of the queue. Null: the table has no such column. */
  readonly menu?: ReactNode | null | undefined;
}) {
  const { org, address, warningCount } = run;
  const note = run.state === "running" ? run.step : run.why == null ? null : notPassedText(strings, run.why);
  const start = (
    <>
      <LocalTime capabilities={capabilities} strings={strings} time={run.createdAt} /> ·{" "}
      <span className="inline-block max-w-full">
        <Marked text={actorOf(strings, run)} words={words} />
      </span>
    </>
  );
  const time = <RunTime strings={strings} run={run} />;
  const project = scope === "all" && (
    <RowPart inText>
      <PageLink capabilities={capabilities} to="/{org}/projects/{address}" params={{ org, address }}>
        <Marked text={run.projectName} words={words} />
      </PageLink>
    </RowPart>
  );
  const branch = hasBranch(scope) && (
    <RowPart>
      <BranchRef capabilities={capabilities} org={org} address={address} branch={run.branch} words={words} />
    </RowPart>
  );
  return (
    <LinkRow as="tr" className="align-top">
      <Table.Cell>
        <div className="flex">
          {/* The row opens the run. */}
          <RunStateLabel
            capabilities={capabilities}
            strings={strings}
            org={org}
            address={address}
            run={run}
            link={false}
            word="wide"
          />
        </div>
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-col items-start gap-1 wrap-anywhere text-kumo-subtle">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <RowLink
              capabilities={capabilities}
              to="/{org}/projects/{address}/runs/{run}"
              params={{ org, address, run: run.run }}
            >
              <Marked text={fill(strings.states.run, { run: run.run })} words={words} />
            </RowLink>
            {warningCount > 0 && <WarningBadge strings={strings} count={warningCount} />}
          </span>
          {scope !== "build" && <RunTask capabilities={capabilities} strings={strings} run={run} words={words} />}
          {note != null && note !== "" && <span>{note}</span>}
          <StateOnPhone strings={strings} run={run} />
          {(project !== false || branch !== false) && (
            <div className="hidden max-w-full flex-wrap items-center gap-x-2 gap-y-1 upto640:flex">
              {project}
              {branch}
            </div>
          )}
          <div className="hidden flex-wrap items-center gap-x-2 gap-y-1 upto640:flex">
            <span>{start}</span>
            {time}
          </div>
        </div>
      </Table.Cell>
      {project !== false && <Table.Cell className="wrap-anywhere upto640:hidden">{project}</Table.Cell>}
      {branch !== false && (
        <Table.Cell className="upto640:hidden">
          {/* A long name is cut at the end of the column. */}
          <div className="flex">{branch}</div>
        </Table.Cell>
      )}
      <Table.Cell className="upto640:hidden">
        <div className="flex flex-col gap-1 wrap-anywhere text-kumo-subtle">
          <span>{start}</span>
          {time}
        </div>
      </Table.Cell>
      {menu != null && (
        <Table.Cell>
          <div className="-my-1.5 flex justify-end">
            <RowPart>{menu}</RowPart>
          </div>
        </Table.Cell>
      )}
    </LinkRow>
  );
}

/** A run of the queue whose project the person cannot see. */
function HiddenItem({
  strings,
  run,
}: {
  readonly strings: CloudStrings;
  readonly run: Extract<QueuedRun, { readonly kind: "hidden" }>;
}) {
  const text = stateText(strings, run.state, run);
  return (
    <Table.Row className="align-top text-kumo-subtle">
      <Table.Cell>
        <div className="flex items-center gap-1.5 whitespace-nowrap text-kumo-default" title={text}>
          <StateIcon state={run.state} size={16} />
          <span className="upto640:sr-only">{text}</span>
        </div>
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-col items-start gap-1">
          <span>{strings.runs.hidden}</span>
          <StateOnPhone strings={strings} run={run} />
          <div className="hidden upto640:block">
            <RunTime strings={strings} run={run} />
          </div>
        </div>
      </Table.Cell>
      <Table.Cell className="upto640:hidden" />
      <Table.Cell className="upto640:hidden" />
      <Table.Cell className="upto640:hidden">
        <RunTime strings={strings} run={run} />
      </Table.Cell>
      <Table.Cell />
    </Table.Row>
  );
}

/** The one table of runs. `menus`: the last column has the menus of the queue. */
function RunsTable({
  strings,
  scope,
  menus,
  children,
}: {
  readonly strings: CloudStrings;
  readonly scope: Scope;
  readonly menus?: boolean | null | undefined;
  readonly children: ReactNode;
}) {
  const branch = hasBranch(scope);
  return (
    <LayerCard>
      <Table layout="fixed">
        <colgroup>
          <col className="w-[176px] upto640:w-[44px]" />
          <col />
          {scope === "all" && <col className="w-[160px] upto640:hidden" />}
          {branch && <col className="w-[264px] upto640:hidden" />}
          <col className="w-[270px] upto640:hidden" />
          {menus === true && <col className="w-[60px]" />}
        </colgroup>
        <Table.Header className="upto640:hidden">
          <Table.Row>
            <Table.Head>{strings.runs.state}</Table.Head>
            <Table.Head>{strings.runs.run}</Table.Head>
            {scope === "all" && <Table.Head>{strings.runs.project}</Table.Head>}
            {branch && <Table.Head>{strings.runs.branch}</Table.Head>}
            <Table.Head>{strings.runs.started}</Table.Head>
            {menus === true && (
              <Table.Head>
                <span className="sr-only">{strings.runs.actions}</span>
              </Table.Head>
            )}
          </Table.Row>
        </Table.Header>
        <Table.Body>{children}</Table.Body>
      </Table>
    </LayerCard>
  );
}

/** The runs of a draft, of a version or of a build. */
export function BranchRuns({
  capabilities,
  strings,
  scope,
  runs,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<TableCapability>;
  readonly scope: "branch" | "build";
  readonly runs: readonly RunRow[];
}) {
  if (runs.length === 0) return <Empty title={strings.runs.none} />;
  return (
    <RunsTable strings={strings} scope={scope}>
      {runs.map((run) => (
        <RunItem key={run.run} capabilities={capabilities} strings={strings} run={run} scope={scope} />
      ))}
    </RunsTable>
  );
}

/** The texts of a row that the search reads: those of the server for a run that ended (`crates/aula-cloud-bff/src/runs.rs`). */
const textsOf = (strings: CloudStrings, run: RunRow, scope: Scope): readonly string[] => [
  fill(strings.states.run, { run: run.run }),
  fill(strings.runs[run.makes.kind], { id: run.id }),
  makesText(strings, run.makes),
  run.branch,
  run.person,
  ...(scope === "all" ? [run.projectName] : []),
];

/** The queue, then the runs that ended, of all the projects or of one. With no run that runs or waits, there is no queue. The
 * page has the whole queue, so the browser searches it. */
export function RunsList({
  capabilities,
  strings,
  rights,
  address,
  list: { search, onCursor },
  queue,
  runs,
}: Pick<RunsProps, "queue" | "runs"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<TableCapability>;
  readonly rights: readonly Right[];
  /** The project of the list. Null: all the projects, and each row has its project. */
  readonly address: string | null | undefined;
  readonly list: Pick<ReturnType<typeof useServerList>, "search" | "onCursor">;
}) {
  const scope = address == null ? "all" : "project";
  const { url } = usePage();
  const { words } = search;
  const waiting = queue.runs.filter(
    (queued) => words.length === 0 || (queued.kind === "shown" && matches(words, textsOf(strings, queued.run, scope))),
  );
  const hasQueue = waiting.length > 0;
  const ended = (
    <EndedRuns
      capabilities={capabilities}
      strings={strings}
      scope={scope}
      search={search}
      menus={hasQueue}
      runs={runs}
      onCursor={onCursor}
    />
  );
  return (
    <>
      <ListHead strings={strings} search={search} />
      {queue.runs.length > 0 && <ReloadPage every="building" />}
      {hasQueue && (
        <section aria-label={strings.runs.queue} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <Text variant="heading" as="h2">
              {strings.runs.queue}
            </Text>
            <Text variant="secondary" as="span">
              {fill(strings.runs.running, { count: countText(queue.running, strings) })}
            </Text>
          </div>
          <RunsTable strings={strings} scope={scope} menus>
            {waiting.map((queued, at) =>
              queued.kind === "shown" ? (
                <RunItem
                  key={queued.run.run}
                  capabilities={capabilities}
                  strings={strings}
                  run={queued.run}
                  scope={scope}
                  words={words}
                  menu={
                    rights.includes("stopRun") ? (
                      <RunMenu capabilities={capabilities} strings={strings} run={queued.run} back={url} />
                    ) : (
                      ""
                    )
                  }
                />
              ) : (
                <HiddenItem strings={strings} key={at} run={queued} />
              ),
            )}
          </RunsTable>
        </section>
      )}
      {hasQueue ? (
        <section aria-label={strings.runs.ended} className="flex flex-col gap-2">
          <Text variant="heading" as="h2">
            {strings.runs.ended}
          </Text>
          {ended}
        </section>
      ) : (
        ended
      )}
    </>
  );
}

/** A page of the runs that ended. */
function EndedRuns({
  capabilities,
  strings,
  scope,
  search,
  menus,
  runs,
  onCursor,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<TableCapability>;
  readonly scope: "all" | "project";
  readonly search: ListSearch;
  /** Whether the table has the empty column of the menus, so that its columns are those of the queue. */
  readonly menus: boolean;
  readonly runs: RunsProps["runs"];
  readonly onCursor: (cursor: string | null | undefined) => void;
}) {
  const { words } = search;
  if (runs.items.length === 0) {
    return <EmptyList strings={strings} search={search} title={strings.runs.noneEnded} />;
  }
  return (
    <>
      <RunsTable strings={strings} scope={scope} menus={menus}>
        {runs.items.map((run) => (
          <RunItem
            key={run.run}
            capabilities={capabilities}
            strings={strings}
            run={run}
            scope={scope}
            words={words}
            menu={menus ? "" : null}
          />
        ))}
      </RunsTable>
      <PageAfterControls strings={strings} page={runs} onCursor={onCursor} />
    </>
  );
}
