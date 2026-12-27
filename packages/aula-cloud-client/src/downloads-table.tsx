// The MP4 files of a project: the list of the Downloads tab.
import type { Capabilities } from "@beff/diy";
import { Empty, LayerCard, Link, LinkButton, Table } from "@cloudflare/kumo";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { InertiaLink, useAction } from "aula-inertia/react";

import { ActionsMenu, moveToTop, stopWork } from "./active-build.tsx";
import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { DownloadRow, DownloadsProps, DownloadState } from "./generated/contract.ts";
import { StateIcon } from "./git-parts.tsx";
import { PageAfterControls } from "./page-controls.tsx";
import { actorOf, day, ordinal, shortTime } from "./page-texts.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { filePrompt } from "./prompts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";

type ListCapability = CloudInertiaCapability | CalendarCapability | ClipboardCapability;

/** The icon of each state, as that of a build. */
const ICONS = { waits: "queued", runs: "running", ready: "passed", failed: "failed", expired: "none" } as const;

/** The state in words. */
const stateText = (state: DownloadState): string => {
  if (state.kind === "waits") return `Queued, ${ordinal(state.place)}`;
  if (state.kind === "runs") return `Generating, ${String(state.percent ?? 0)}%`;
  if (state.kind === "ready") return `Ready, ${state.size}`;
  return state.kind === "failed" ? "Failed" : "Expired";
};

const isWaiting = ({ state }: DownloadRow): boolean => state.kind === "waits" || state.kind === "runs";

/** The menu of a file that waits or runs. The first one of the queue is at the top already. */
function FileMenu({
  capabilities,
  space,
  address,
  row: { id, title, state },
  back,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  readonly row: DownloadRow;
  readonly back: string;
}) {
  const move = useAction(capabilities, "/{space}/actions/download/move-to-top", { space });
  const stop = useAction(capabilities, "/{space}/actions/download/stop", { space });
  const body = { address, file: id, back };
  return (
    <ActionsMenu
      name={`the file of ${title}`}
      actions={[
        ...(state.kind === "waits" && state.place > 1 ? [moveToTop(move.pending, () => move.submit(body))] : []),
        stopWork(stop.pending, () => stop.submit(body)),
      ]}
    />
  );
}

/** The state of a file, and what a person can do with it. */
function FileState({
  capabilities,
  space,
  address,
  archived,
  row,
  back,
}: {
  readonly capabilities: Capabilities<ListCapability>;
  readonly space: string;
  readonly address: string;
  readonly archived: boolean;
  readonly row: DownloadRow;
  readonly back: string;
}) {
  const { state, title } = row;
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="flex items-center gap-1.5 whitespace-nowrap tabular-nums upto640:flex-wrap">
        <StateIcon state={ICONS[state.kind]} size={16} />
        {stateText(state)}
        {isWaiting(row) && (
          <span className="-my-1.5">
            <FileMenu capabilities={capabilities} space={space} address={address} row={row} back={back} />
          </span>
        )}
      </span>
      {state.kind === "ready" && (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <LinkButton
            variant="secondary"
            size="sm"
            icon={<DownloadSimpleIcon size={14} aria-hidden="true" />}
            href={state.href}
            aria-label={`Download the file of ${title}`}
          >
            Download
          </LinkButton>
          <time className="text-kumo-subtle" dateTime={state.until} title={shortTime(state.until)}>
            until {day(capabilities.calendar.local(state.until))}
          </time>
        </span>
      )}
      {state.kind === "failed" && <span className="wrap-anywhere text-kumo-subtle">{state.error}</span>}
      {/* Nobody exports a video of an archived project. */}
      {(state.kind === "failed" || state.kind === "expired") && !archived && (
        <span className="-ml-2">
          <AskAgent capabilities={capabilities} prompt={filePrompt(address, row)} place="card" />
        </span>
      )}
    </div>
  );
}

/** One file. On a phone, its version, options, person and time are under the title of its video. */
function FileRow({
  capabilities,
  space,
  address,
  archived,
  row,
  back,
}: {
  readonly capabilities: Capabilities<ListCapability>;
  readonly space: string;
  readonly address: string;
  readonly archived: boolean;
  readonly row: DownloadRow;
  readonly back: string;
}) {
  const time = (
    <time dateTime={row.askedAt} title={shortTime(row.askedAt)}>
      {row.time}
    </time>
  );
  return (
    <Table.Row className="align-top">
      <Table.Cell className="wrap-anywhere">
        <Link
          variant="plain"
          className="font-medium text-kumo-strong"
          render={
            <InertiaLink
              capabilities={capabilities}
              to="/{space}/projects/{address}/commit/{commit}/videos/{video}"
              params={{ space, address, commit: row.commit, video: row.video }}
            />
          }
        >
          {row.title}
        </Link>
        <span className="mt-1 hidden flex-col gap-0.5 text-kumo-subtle upto640:flex">
          <span>{row.version}</span>
          <span>{row.options}</span>
          <span>{actorOf(row)}</span>
          {time}
        </span>
      </Table.Cell>
      <Table.Cell className="wrap-anywhere upto640:hidden">{row.version}</Table.Cell>
      <Table.Cell className="upto640:hidden">{row.options}</Table.Cell>
      <Table.Cell className="wrap-anywhere upto640:hidden">{actorOf(row)}</Table.Cell>
      <Table.Cell className="whitespace-nowrap upto640:hidden">{time}</Table.Cell>
      <Table.Cell>
        <FileState
          capabilities={capabilities}
          space={space}
          address={address}
          archived={archived}
          row={row}
          back={back}
        />
      </Table.Cell>
    </Table.Row>
  );
}

/** Which files the list has, when it does not have all of them, and the link to all. */
function Filter({
  capabilities,
  space,
  address,
  text,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  readonly text: string;
}) {
  return (
    <p className="m-0 flex flex-wrap gap-x-3 gap-y-1">
      <span className="wrap-anywhere">{text}</span>
      <Link
        render={
          <InertiaLink
            capabilities={capabilities}
            to="/{space}/projects/{address}/downloads"
            params={{ space, address }}
          />
        }
      >
        Show all the files
      </Link>
    </p>
  );
}

export function DownloadsList({
  capabilities,
  space,
  address,
  archived,
  query,
  title,
  downloads,
  back,
}: Pick<DownloadsProps, "query" | "title" | "downloads"> & {
  readonly capabilities: Capabilities<ListCapability>;
  readonly space: string;
  readonly address: string;
  readonly archived: boolean;
  /** The page after an action. */
  readonly back: string;
}) {
  const filter = query.file == null ? (title == null ? null : `The files of the video ${title}`) : "One file";
  return (
    <>
      {filter != null && <Filter capabilities={capabilities} space={space} address={address} text={filter} />}
      {downloads.items.length === 0 ? (
        <Empty
          title="No file yet"
          description="To get the MP4 file of a video, select Download video in the menu of the video."
        />
      ) : (
        <LayerCard>
          <Table layout="fixed">
            <colgroup>
              <col />
              <col className="w-[120px] upto640:hidden" />
              <col className="w-[170px] upto640:hidden" />
              <col className="w-[200px] upto640:hidden" />
              <col className="w-[110px] upto640:hidden" />
              <col className="w-[240px] upto640:w-[176px]" />
            </colgroup>
            <Table.Header>
              <Table.Row>
                <Table.Head>Video</Table.Head>
                <Table.Head className="upto640:hidden">Version</Table.Head>
                <Table.Head className="upto640:hidden">Options</Table.Head>
                <Table.Head className="upto640:hidden">Asked by</Table.Head>
                <Table.Head className="upto640:hidden">When</Table.Head>
                <Table.Head>State</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {downloads.items.map((row) => (
                <FileRow
                  key={row.id}
                  capabilities={capabilities}
                  space={space}
                  address={address}
                  archived={archived}
                  row={row}
                  back={back}
                />
              ))}
            </Table.Body>
          </Table>
        </LayerCard>
      )}
      <PageAfterControls
        page={downloads}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/{space}/actions/downloads/show",
            { space },
            { address, query, cursor },
            { only: ["downloads"], preserveState: true },
          )
        }
      />
      {/* A reload gives the first page. */}
      {downloads.previousCursor == null && downloads.items.some(isWaiting) && (
        <ReloadWhileBuilding only={["downloads"]} />
      )}
    </>
  );
}
