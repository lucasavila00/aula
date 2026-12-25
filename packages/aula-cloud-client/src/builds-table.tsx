// The lists of the builds, and the queue. In a list, a commit is one row, with its newest build.
import type { Capabilities } from "@beff/diy";
import { Banner, Button, Empty, LayerCard, Link, Table, Text } from "@cloudflare/kumo";
import { ClockIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import { Link as InertiaLink, navigate, useAction } from "aula-inertia/react";
import type { ReactNode } from "react";

import { BuildMenu } from "./active-build.tsx";
import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { DoneBy } from "./done-by.tsx";
import { FactsLine } from "./facts-line.tsx";
import type { BuildsProps, ListedBuild, QueuedBuild } from "./generated/contract.ts";
import { BranchRef, BuildState, CommitRef, StateIcon, stateText, WarningCount } from "./git-parts.tsx";
import { LocalTime } from "./local-time.tsx";
import { PageControls } from "./page-controls.tsx";
import { actorOf, duration, isActive, plural } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";

/** How long a build ran, or runs or waits until now. */
export function BuildTime({
  build: { place, milliseconds },
}: {
  readonly build: Pick<ListedBuild, "place" | "milliseconds">;
}) {
  if (milliseconds == null) return null;
  return (
    <span className="flex items-center gap-1 tabular-nums">
      <ClockIcon size={14} aria-hidden="true" className="flex-none" />
      <span className={place == null ? "sr-only" : ""}>{place == null ? "Duration" : "waits"}</span>
      {duration(milliseconds)}
    </span>
  );
}

/** When a build started, and who started it. */
export function BuildStart({
  capabilities,
  build,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
  readonly build: Pick<ListedBuild, "createdAt" | "person" | "platform">;
}) {
  return (
    <>
      <LocalTime capabilities={capabilities} time={build.createdAt} /> ·{" "}
      <span className="inline-block max-w-full">{actorOf(build)}</span>
    </>
  );
}

/** The state in full, on a phone: the column has only its icon, and a build that waits has a place. */
export function PlaceOnPhone({ build: { state, place } }: { readonly build: Pick<ListedBuild, "state" | "place"> }) {
  return place == null ? null : (
    <span aria-hidden="true" className="hidden upto640:inline">
      {stateText(state, place)}
    </span>
  );
}

/** What a list has the builds of. A list of all the projects has the column Project, and a list of a branch has no column
 * Branch. */
type Scope = "all" | "project" | "branch";

/** One build. On a phone, its project, branch, start and duration are under its subject. */
function BuildItem({
  capabilities,
  build,
  scope,
  attempts,
  menu,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly build: ListedBuild;
  readonly scope: Scope;
  /** The number of the builds of the commit. */
  readonly attempts: number;
  /** The menu of a build of the queue. */
  readonly menu?: ReactNode | null | undefined;
}) {
  const { address, commit, n, version, warningCount } = build;
  const link = { to: "/projects/{address}/builds/{commit}/{n}", params: { address, commit, n } } as const;
  const note = build.state === "running" ? build.step : build.error;
  const start = <BuildStart capabilities={capabilities} build={build} />;
  const time = <BuildTime build={build} />;
  const project = scope === "all" && (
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
  const branch = scope !== "branch" && (
    <BranchRef capabilities={capabilities} address={address} branch={build.branch} />
  );
  return (
    <Table.Row className="cursor-pointer align-top hover:bg-kumo-tint" onClick={() => navigate(capabilities, link)}>
      <Table.Cell>
        <div className="flex">
          <BuildState
            capabilities={capabilities}
            address={address}
            build={build}
            place={build.place}
            link
            word="wide"
          />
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
              ...(attempts > 1 ? [{ id: "attempt", fact: `Attempt ${String(n)} of ${String(attempts)}` }] : []),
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
          <PlaceOnPhone build={build} />
          {branch !== false && (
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
        // The menu does not open the page of the build.
        <Table.Cell className="cursor-default" onClick={(event) => event.stopPropagation()}>
          <div className="-my-1.5 flex justify-end">{menu}</div>
        </Table.Cell>
      )}
    </Table.Row>
  );
}

/** A build of the queue whose project the person cannot see. */
function HiddenItem({ build }: { readonly build: Extract<QueuedBuild, { readonly kind: "hidden" }> }) {
  const text = stateText(build.state, build.place);
  return (
    <Table.Row className="align-top text-kumo-subtle">
      <Table.Cell>
        <div className="flex items-center gap-1.5 whitespace-nowrap text-kumo-default" title={text}>
          <StateIcon state={build.state} size={16} />
          <span className="upto640:sr-only">{text}</span>
        </div>
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-col items-start gap-1">
          <span>A build of a project that you cannot see</span>
          <PlaceOnPhone build={build} />
          <div className="hidden upto640:block">
            <BuildTime build={build} />
          </div>
        </div>
      </Table.Cell>
      <Table.Cell className="upto640:hidden" />
      <Table.Cell className="upto640:hidden" />
      <Table.Cell className="upto640:hidden">
        <BuildTime build={build} />
      </Table.Cell>
      <Table.Cell />
    </Table.Row>
  );
}

/** The one table of builds. `menus`: each row ends with a menu. */
function BuildsTable({
  scope,
  menus,
  children,
}: {
  readonly scope: Scope;
  readonly menus?: boolean | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <LayerCard>
      <Table layout="fixed">
        <colgroup>
          <col className="w-[136px] upto640:w-[44px]" />
          <col />
          {scope === "all" && <col className="w-[160px] upto640:hidden" />}
          {scope !== "branch" && <col className="w-[264px] upto640:hidden" />}
          <col className="w-[270px] upto640:hidden" />
          {menus === true && <col className="w-[60px]" />}
        </colgroup>
        <Table.Header className="upto640:hidden">
          <Table.Row>
            <Table.Head>State</Table.Head>
            <Table.Head>Build</Table.Head>
            {scope === "all" && <Table.Head>Project</Table.Head>}
            {scope !== "branch" && <Table.Head>Branch</Table.Head>}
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

const NO_BUILD = <Empty title="No build yet" description="A build starts when an agent pushes to a draft." />;

/** The builds of a draft or of a version. */
export function BranchBuilds({
  capabilities,
  builds,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly builds: readonly ListedBuild[];
}) {
  if (builds.length === 0) return NO_BUILD;
  return (
    <section aria-label="Builds">
      <BuildsTable scope="branch">
        {builds.map((build) => (
          <BuildItem
            key={build.id}
            capabilities={capabilities}
            build={build}
            scope="branch"
            attempts={builds.filter(({ commit }) => commit === build.commit).length}
          />
        ))}
      </BuildsTable>
    </section>
  );
}

/** The page of the queue. */
const BUILDS = "/builds";

/** The button that pauses or continues the queue. */
function PauseButton({
  capabilities,
  paused,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly paused: boolean;
}) {
  const pause = useAction(capabilities, "/actions/queue/pause");
  const Icon = paused ? PlayIcon : PauseIcon;
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<Icon size={14} aria-hidden="true" />}
      loading={pause.pending}
      onClick={() => void pause.submit({ paused: !paused })}
    >
      {paused ? "Continue" : "Pause"}
    </Button>
  );
}

/** The queue, then the builds that ended, of all the projects. There is no queue when no build runs or waits and no person
 * paused it. */
export function QueueAndBuilds({
  capabilities,
  queue,
  builds,
}: Pick<BuildsProps, "queue" | "builds"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
}) {
  const { paused } = queue;
  if (queue.builds.length === 0 && paused == null) {
    return <BuildsPage capabilities={capabilities} builds={builds} address={null} />;
  }
  // A reload gives the first page of the builds, so the other pages load only the queue again.
  const only = builds.previousCursor == null ? null : ["queue"];
  return (
    <>
      <ReloadWhileBuilding key={String(only)} only={only} />
      <section aria-label="Queue" className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <Text variant="heading" as="h2">
            Queue
          </Text>
          <span className="ml-auto">
            <Text variant="secondary" as="span">
              {queue.inUse} of {plural(queue.places, "place", "places")} in use
            </Text>
          </span>
          <PauseButton capabilities={capabilities} paused={paused != null} />
        </div>
        {paused != null && (
          <Banner
            role="status"
            variant="alert"
            icon={<PauseIcon size={16} aria-hidden="true" />}
            description={
              <>
                <DoneBy what="Paused" by={paused} />
                No new build starts. The builds that run continue.
              </>
            }
          />
        )}
        {queue.builds.length > 0 && (
          <BuildsTable scope="all" menus>
            {queue.builds.map((queued, at) =>
              queued.kind === "shown" ? (
                <BuildItem
                  key={queued.build.id}
                  capabilities={capabilities}
                  build={queued.build}
                  scope="all"
                  attempts={queued.build.n}
                  menu={
                    <BuildMenu
                      capabilities={capabilities}
                      name={queued.build.subject}
                      build={queued.build}
                      archived={queued.archived}
                      back={BUILDS}
                      afterRestart={BUILDS}
                    />
                  }
                />
              ) : (
                <HiddenItem key={at} build={queued} />
              ),
            )}
          </BuildsTable>
        )}
      </section>
      <section aria-label="Builds" className="flex flex-col gap-2">
        <Text variant="heading" as="h2">
          Builds
        </Text>
        <BuildsPage capabilities={capabilities} builds={builds} address={null} />
      </section>
    </>
  );
}

/** The list of the builds of a project. */
export function BuildsList({
  capabilities,
  builds,
  address,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly builds: BuildsProps["builds"];
  readonly address: string;
}) {
  return (
    <>
      {/* A reload gives the first page. */}
      {builds.previousCursor == null && builds.items.some(isActive) && <ReloadWhileBuilding />}
      <BuildsPage capabilities={capabilities} builds={builds} address={address} />
    </>
  );
}

/** A page of the builds of a project, or of all the projects. */
function BuildsPage({
  capabilities,
  builds,
  address,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly builds: BuildsProps["builds"];
  /** The project of the list. Null: all the projects, and each row has its project. */
  readonly address: string | null | undefined;
}) {
  const scope = address == null ? "all" : "project";
  if (builds.items.length === 0) {
    return address == null ? (
      <Empty
        title="No build ended yet"
        description="A build starts when an agent pushes to a draft. It shows here when it ends."
      />
    ) : (
      NO_BUILD
    );
  }
  return (
    <>
      <BuildsTable scope={scope}>
        {builds.items.map((build) => (
          <BuildItem key={build.id} capabilities={capabilities} build={build} scope={scope} attempts={build.n} />
        ))}
      </BuildsTable>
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
