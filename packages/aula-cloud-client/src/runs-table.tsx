// The lists of the runs, and the queue. The run of a build and the run of a download have the same row.
import type { Capabilities } from "@beff/diy";
import { Empty, LayerCard, Link, Table, Text } from "@cloudflare/kumo";
import { ClockIcon } from "@phosphor-icons/react";
import { InertiaLink, navigate } from "aula-inertia/react";
import type { ReactNode } from "react";

import { cloudApp } from "./app.ts";
import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { QueuedRun, RunRow, RunsProps } from "./generated/contract.ts";
import { BranchRef, RunLink, RunStateLabel, StateIcon, stateText, WarningBadge } from "./git-parts.tsx";
import { LocalTime } from "./local-time.tsx";
import { PageAfterControls } from "./page-controls.tsx";
import { actorOf, duration, plural } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";
import { RunMenu } from "./run-actions.tsx";

type TableCapability = CloudInertiaCapability | CalendarCapability;

/** The word for each kind, at the start of a line. */
const KINDS = { build: "Build", download: "Download" } as const;

/** How long a run took, or runs or waits until now. */
export function RunTime({ run: { place, milliseconds } }: { readonly run: Pick<RunRow, "place" | "milliseconds"> }) {
  if (milliseconds == null) return null;
  return (
    <span className="flex items-center gap-1 tabular-nums">
      <ClockIcon size={14} aria-hidden="true" className="flex-none" />
      <span className={place == null ? "sr-only" : ""}>{place == null ? "Duration" : "waits"}</span>
      {duration(milliseconds)}
    </span>
  );
}

/** What a run makes, with the link to it: `Build 122 · Say the price of an old bond`. */
export function RunTask({
  capabilities,
  run: { kind, id, detail, href },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly run: Pick<RunRow, "kind" | "id" | "detail" | "href">;
}) {
  return (
    <span className="text-kumo-default">
      <Link
        variant="plain"
        render={<InertiaLink capabilities={capabilities} href={href} onClick={(event) => event.stopPropagation()} />}
      >
        {KINDS[kind]} {id}
      </Link>
      {" · "}
      {detail}
    </span>
  );
}

/** The state in full, on a phone: the column has only its icon. */
function StateOnPhone({ run }: { readonly run: Pick<RunRow, "state" | "place"> & Partial<Pick<RunRow, "percent">> }) {
  return run.place == null && run.percent == null ? null : (
    <span aria-hidden="true" className="hidden upto640:inline">
      {stateText(run.state, run)}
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
  run,
  scope,
  codeMode,
  menu,
}: {
  readonly capabilities: Capabilities<TableCapability>;
  readonly run: RunRow;
  readonly scope: Scope;
  /** Whether the row has the branch. */
  readonly codeMode: boolean;
  /** The menu of a run of the queue. Null: the table has no such column. */
  readonly menu?: ReactNode | null | undefined;
}) {
  const { org, address, warningCount } = run;
  const link = { to: "/{org}/projects/{address}/runs/{run}", params: { org, address, run: run.run } } as const;
  const note = run.state === "running" ? run.step : run.error;
  const start = (
    <>
      <LocalTime capabilities={capabilities} time={run.createdAt} /> ·{" "}
      <span className="inline-block max-w-full">{actorOf(run)}</span>
    </>
  );
  const time = <RunTime run={run} />;
  const project = scope === "all" && (
    <Link
      variant="plain"
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/{org}/projects/{address}"
          params={{ org, address }}
          onClick={(event) => event.stopPropagation()}
        />
      }
    >
      {run.projectName}
    </Link>
  );
  const branch = codeMode && hasBranch(scope) && (
    <BranchRef capabilities={capabilities} org={org} address={address} branch={run.branch} />
  );
  return (
    <Table.Row className="cursor-pointer align-top hover:bg-kumo-tint" onClick={() => navigate(capabilities, link)}>
      <Table.Cell>
        <div className="flex">
          <RunStateLabel capabilities={capabilities} org={org} address={address} run={run} link word="wide" />
        </div>
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-col items-start gap-1 wrap-anywhere text-kumo-subtle">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">
              <RunLink capabilities={capabilities} run={run} />
            </span>
            {warningCount > 0 && <WarningBadge count={warningCount} />}
          </span>
          {scope !== "build" && <RunTask capabilities={capabilities} run={run} />}
          {note != null && note !== "" && <span>{note}</span>}
          <StateOnPhone run={run} />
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
        // The menu does not open the page of the run.
        <Table.Cell className="cursor-default" onClick={(event) => event.stopPropagation()}>
          <div className="-my-1.5 flex justify-end">{menu}</div>
        </Table.Cell>
      )}
    </Table.Row>
  );
}

/** A run of the queue whose project the person cannot see. */
function HiddenItem({
  run,
  codeMode,
}: {
  readonly run: Extract<QueuedRun, { readonly kind: "hidden" }>;
  readonly codeMode: boolean;
}) {
  const text = stateText(run.state, run);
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
          <span>A run of a project that you cannot see</span>
          <StateOnPhone run={run} />
          <div className="hidden upto640:block">
            <RunTime run={run} />
          </div>
        </div>
      </Table.Cell>
      <Table.Cell className="upto640:hidden" />
      {codeMode && <Table.Cell className="upto640:hidden" />}
      <Table.Cell className="upto640:hidden">
        <RunTime run={run} />
      </Table.Cell>
      <Table.Cell />
    </Table.Row>
  );
}

/** The one table of runs. `menus`: the last column has the menus of the queue. */
function RunsTable({
  scope,
  codeMode,
  menus,
  children,
}: {
  readonly scope: Scope;
  readonly codeMode: boolean;
  readonly menus?: boolean | null | undefined;
  readonly children: ReactNode;
}) {
  const branch = codeMode && hasBranch(scope);
  return (
    <LayerCard>
      <Table layout="fixed">
        <colgroup>
          <col className="w-[136px] upto640:w-[44px]" />
          <col />
          {scope === "all" && <col className="w-[160px] upto640:hidden" />}
          {branch && <col className="w-[264px] upto640:hidden" />}
          <col className="w-[270px] upto640:hidden" />
          {menus === true && <col className="w-[60px]" />}
        </colgroup>
        <Table.Header className="upto640:hidden">
          <Table.Row>
            <Table.Head>State</Table.Head>
            <Table.Head>Run</Table.Head>
            {scope === "all" && <Table.Head>Project</Table.Head>}
            {branch && <Table.Head>Branch</Table.Head>}
            <Table.Head>Started</Table.Head>
            {menus === true && (
              <Table.Head>
                <span className="sr-only">Actions</span>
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
  scope,
  runs,
}: {
  readonly capabilities: Capabilities<TableCapability>;
  readonly scope: "branch" | "build";
  readonly runs: readonly RunRow[];
}) {
  if (runs.length === 0) return <Empty title="No run yet" description="A run starts when an agent pushes a commit." />;
  return (
    <RunsTable scope={scope} codeMode>
      {runs.map((run) => (
        <RunItem key={run.run} capabilities={capabilities} run={run} scope={scope} codeMode />
      ))}
    </RunsTable>
  );
}

/** The queue, then the runs that ended, of all the projects or of one. With no run that runs or waits, there is no queue. */
export function RunsList({
  capabilities,
  org,
  address,
  codeMode,
  queue,
  runs,
}: Pick<RunsProps, "org" | "queue" | "runs"> & {
  readonly capabilities: Capabilities<TableCapability>;
  /** The project of the list. Null: all the projects, and each row has its project. */
  readonly address: string | null | undefined;
  readonly codeMode: boolean;
}) {
  const scope = address == null ? "all" : "project";
  const hasQueue = queue.runs.length > 0;
  const ended = (
    <EndedRuns
      capabilities={capabilities}
      org={org}
      address={address}
      codeMode={codeMode}
      menus={hasQueue}
      runs={runs}
    />
  );
  if (!hasQueue) return ended;
  const page =
    address == null
      ? cloudApp.href({ to: "/{org}/runs", params: { org } })
      : cloudApp.href({ to: "/{org}/projects/{address}/runs", params: { org, address } });
  // A reload gives the first page of the runs, so the other pages load only the queue again.
  const only = runs.previousCursor == null ? null : ["queue"];
  return (
    <>
      <ReloadWhileBuilding key={String(only)} only={only} />
      <section aria-label="Queue" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <Text variant="heading" as="h2">
            Queue
          </Text>
          <Text variant="secondary" as="span">
            {queue.inUse} of {plural(queue.places, "place", "places")} in use
          </Text>
        </div>
        <RunsTable scope={scope} codeMode={codeMode} menus>
          {queue.runs.map((queued, at) =>
            queued.kind === "shown" ? (
              <RunItem
                key={queued.run.run}
                capabilities={capabilities}
                run={queued.run}
                scope={scope}
                codeMode={codeMode}
                menu={<RunMenu capabilities={capabilities} run={queued.run} back={page} />}
              />
            ) : (
              <HiddenItem key={at} run={queued} codeMode={codeMode} />
            ),
          )}
        </RunsTable>
      </section>
      <section aria-label="Ended" className="flex flex-col gap-2">
        <Text variant="heading" as="h2">
          Ended
        </Text>
        {ended}
      </section>
    </>
  );
}

/** A page of the runs that ended. */
function EndedRuns({
  capabilities,
  org,
  address,
  codeMode,
  menus,
  runs,
}: {
  readonly capabilities: Capabilities<TableCapability>;
  readonly org: string;
  readonly address: string | null | undefined;
  readonly codeMode: boolean;
  /** Whether the table has the empty column of the menus, so that its columns are those of the queue. */
  readonly menus: boolean;
  readonly runs: RunsProps["runs"];
}) {
  const scope = address == null ? "all" : "project";
  if (runs.items.length === 0) {
    return (
      <Empty
        title="No run ended yet"
        description="A run starts when an agent pushes to a draft or asks for an MP4 file. It shows here when it ends."
      />
    );
  }
  return (
    <>
      <RunsTable scope={scope} codeMode={codeMode} menus={menus}>
        {runs.items.map((run) => (
          <RunItem
            key={run.run}
            capabilities={capabilities}
            run={run}
            scope={scope}
            codeMode={codeMode}
            menu={menus ? "" : null}
          />
        ))}
      </RunsTable>
      <PageAfterControls
        page={runs}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/{org}/actions/runs/show",
            { org },
            { address, cursor },
            { only: ["runs"], preserveState: true },
          )
        }
      />
    </>
  );
}
