// The lists of the builds. A commit is one row, with its newest build.
import type { Capabilities } from "@beff/diy";
import { Empty, LayerCard, Link, Table } from "@cloudflare/kumo";
import { ClockIcon } from "@phosphor-icons/react";
import { Link as InertiaLink, navigate } from "aula-inertia/react";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { FactsLine } from "./facts-line.tsx";
import type { BuildsProps, ListedBuild } from "./generated/contract.ts";
import { BranchRef, BuildState, CommitRef, WarningCount } from "./git-parts.tsx";
import { PageControls } from "./page-controls.tsx";
import { actorOf, dayName, duration, hour, isActive, shortTime } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";

/** One build. On a phone, its project, branch, start and duration are under its subject. */
function BuildItem({
  capabilities,
  build,
  showProject,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly build: ListedBuild;
  readonly showProject: boolean;
}) {
  const { address, commit, n, version, warningCount, milliseconds } = build;
  const link = { to: "/projects/{address}/builds/{commit}/{n}", params: { address, commit, n } } as const;
  const note = build.state === "running" ? build.step : build.error;
  const local = capabilities.calendar.local(build.createdAt);
  const start = (
    <>
      <time dateTime={build.createdAt} title={shortTime(build.createdAt)} className="whitespace-nowrap">
        {dayName(local.slice(0, 10), capabilities.calendar.days())}, {hour(local)}
      </time>{" "}
      · <span className="inline-block max-w-full">{actorOf(build)}</span>
    </>
  );
  const time = milliseconds != null && (
    <span className="flex items-center gap-1 tabular-nums">
      <ClockIcon size={14} aria-label="Duration" className="flex-none" />
      {duration(milliseconds)}
    </span>
  );
  const project = showProject && (
    <Link
      variant="plain"
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/projects/{address}"
          params={{ address }}
          onClick={(event) => event.stopPropagation()}
        />
      }
    >
      {build.projectName}
    </Link>
  );
  const branch = <BranchRef capabilities={capabilities} address={address} branch={build.branch} />;
  return (
    <Table.Row className="cursor-pointer align-top hover:bg-kumo-tint" onClick={() => navigate(capabilities, link)}>
      <Table.Cell>
        <div className="flex">
          <BuildState capabilities={capabilities} address={address} build={build} link word="wide" />
        </div>
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-col items-start gap-1 wrap-anywhere text-kumo-subtle">
          <InertiaLink
            capabilities={capabilities}
            {...link}
            className="font-medium text-kumo-strong hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {build.subject}
          </InertiaLink>
          <FactsLine
            facts={[
              { id: "commit", fact: <CommitRef capabilities={capabilities} address={address} commit={commit} /> },
              ...(n > 1 ? [{ id: "attempt", fact: `Attempt ${String(n)} of ${String(n)}` }] : []),
              ...(version == null
                ? []
                : [
                    {
                      id: "version",
                      fact: (
                        <Link
                          variant="plain"
                          render={
                            <InertiaLink
                              capabilities={capabilities}
                              to="/projects/{address}/history/{version}"
                              params={{ address, version }}
                              onClick={(event) => event.stopPropagation()}
                            />
                          }
                        >
                          version {String(version)}
                        </Link>
                      ),
                    },
                  ]),
              ...(warningCount === 0 ? [] : [{ id: "warnings", fact: <WarningCount count={warningCount} /> }]),
            ]}
          />
          {note != null && note !== "" && <span>{note}</span>}
          <div className="hidden max-w-full flex-wrap items-center gap-x-2 gap-y-1 upto640:flex">
            {project}
            {branch}
          </div>
          <div className="hidden flex-wrap items-center gap-x-2 gap-y-1 upto640:flex">
            <span>{start}</span>
            {time}
          </div>
        </div>
      </Table.Cell>
      {showProject && <Table.Cell className="wrap-anywhere upto640:hidden">{project}</Table.Cell>}
      <Table.Cell className="upto640:hidden">
        {/* A long name is cut at the end of the column. */}
        <div className="flex">{branch}</div>
      </Table.Cell>
      <Table.Cell className="upto640:hidden">
        <div className="flex flex-col gap-1 wrap-anywhere text-kumo-subtle">
          <span>{start}</span>
          {time}
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

/** The one table of builds. */
function BuildsTable({
  capabilities,
  builds,
  showProject,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly builds: readonly ListedBuild[];
  readonly showProject: boolean;
}) {
  return (
    <LayerCard>
      <Table layout="fixed">
        <colgroup>
          <col className="w-[120px] upto640:w-[44px]" />
          <col />
          {showProject && <col className="w-[160px] upto640:hidden" />}
          <col className="w-[240px] upto640:hidden" />
          <col className="w-[270px] upto640:hidden" />
        </colgroup>
        <Table.Header className="upto640:hidden">
          <Table.Row>
            <Table.Head>State</Table.Head>
            <Table.Head>Build</Table.Head>
            {showProject && <Table.Head>Project</Table.Head>}
            <Table.Head>Branch</Table.Head>
            <Table.Head>Started</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {builds.map((build) => (
            <BuildItem key={build.id} capabilities={capabilities} build={build} showProject={showProject} />
          ))}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}

/** A page of the list of the builds of a project, or of all the projects. */
export function BuildsList({
  capabilities,
  builds,
  address,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly builds: BuildsProps["builds"];
  /** The project of the list. Null: all the projects, and each row has its project. */
  readonly address: string | null | undefined;
}) {
  if (builds.items.length === 0) {
    return <Empty title="No build yet" description="A build starts when an agent pushes to a draft." />;
  }
  return (
    <>
      {/* A reload gives the first page. */}
      {builds.previousCursor == null && builds.items.some(isActive) && <ReloadWhileBuilding />}
      <BuildsTable capabilities={capabilities} builds={builds.items} showProject={address == null} />
      <PageControls
        page={builds}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/actions/builds/show",
            { address, cursor },
            { only: ["builds"], preserveState: true },
          )
        }
      />
    </>
  );
}
