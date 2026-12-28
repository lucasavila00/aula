// The downloads of a project, which are the MP4 files of its videos: the list of the Downloads tab.
import type { Capabilities } from "@beff/diy";
import { Empty, LayerCard, Link, LinkButton, Table } from "@cloudflare/kumo";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { InertiaLink } from "aula-inertia/react";

import { cloudApp } from "./app.ts";
import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { DownloadRow, DownloadsProps } from "./generated/contract.ts";
import { READY_WORDS, RunLink, RunStateLabel, StateIcon, StateLabel } from "./git-parts.tsx";
import { PageAfterControls } from "./page-controls.tsx";
import { AskAgent } from "./prompt-dialog.tsx";
import { downloadPrompt } from "./prompts.ts";
import { actorOf, day, isActive, shortTime } from "./page-texts.ts";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";
import { RetryButton } from "./retry-button.tsx";

type ListCapability = CloudInertiaCapability | CalendarCapability | ClipboardCapability;

const isWaiting = ({ state }: DownloadRow): boolean => state.kind === "run" && isActive(state);

/** The state of a download: that of its newest run, or of its file, with Download, or with Retry and Ask agent. Code mode
 * adds the run. */
function DownloadStateCell({
  capabilities,
  org,
  address,
  archived,
  codeMode,
  query,
  row,
}: {
  readonly capabilities: Capabilities<ListCapability>;
  readonly org: string;
  readonly address: string;
  readonly archived: boolean;
  readonly codeMode: boolean;
  readonly query: DownloadsProps["query"];
  readonly row: DownloadRow;
}) {
  const { run, state, title } = row;
  return (
    <div className="flex flex-col items-start gap-1.5">
      {state.kind === "run" && !codeMode ? (
        <StateLabel capabilities={capabilities} words={READY_WORDS} state={state.state} percent={state.percent} />
      ) : state.kind === "run" ? (
        <span className="flex flex-wrap items-center gap-x-1.5">
          <RunStateLabel capabilities={capabilities} org={org} address={address} run={{ ...state, run }} link={false} />
          <span aria-hidden="true">·</span>
          <RunLink capabilities={capabilities} run={{ org, address, run }} />
        </span>
      ) : (
        <span className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
          <StateIcon state={state.kind === "ready" ? "passed" : "none"} size={16} />
          {state.kind === "ready" ? `Ready, ${state.size}` : "Expired"}
        </span>
      )}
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
      {/* Nobody exports a video of an archived project. */}
      {!isWaiting(row) && state.kind !== "ready" && !archived && (
        <span className="flex flex-wrap items-center gap-2">
          <RetryButton
            capabilities={capabilities}
            org={org}
            run={run}
            label={`Retry the file of ${title}`}
            back={cloudApp.href({
              to: "/{org}/projects/{address}/downloads",
              params: { org, address },
              search: { video: query.video, download: query.download },
            })}
          />
          {state.kind === "run" && state.state === "failed" && (
            <AskAgent capabilities={capabilities} prompt={downloadPrompt({ org, address }, row)} place="state" />
          )}
        </span>
      )}
    </div>
  );
}

/** One download. On a phone, its version, options, person and time are under the title of its video. */
function DownloadItem({
  capabilities,
  org,
  address,
  archived,
  codeMode,
  query,
  row,
}: {
  readonly capabilities: Capabilities<ListCapability>;
  readonly org: string;
  readonly address: string;
  readonly archived: boolean;
  readonly codeMode: boolean;
  readonly query: DownloadsProps["query"];
  readonly row: DownloadRow;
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
              to="/{org}/projects/{address}/commit/{commit}/videos/{video}"
              params={{ org, address, commit: row.commit, video: row.video }}
            />
          }
        >
          {row.title}
        </Link>
        {codeMode && <span className="block text-kumo-subtle">Download {row.id}</span>}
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
        <DownloadStateCell
          capabilities={capabilities}
          codeMode={codeMode}
          org={org}
          address={address}
          archived={archived}
          query={query}
          row={row}
        />
      </Table.Cell>
    </Table.Row>
  );
}

/** Which downloads the list has, when it does not have all of them, and the link to all. */
function Filter({
  capabilities,
  org,
  address,
  text,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly text: string;
}) {
  return (
    <p className="m-0 flex flex-wrap gap-x-3 gap-y-1">
      <span className="wrap-anywhere">{text}</span>
      <Link
        render={
          <InertiaLink capabilities={capabilities} to="/{org}/projects/{address}/downloads" params={{ org, address }} />
        }
      >
        Show all the downloads
      </Link>
    </p>
  );
}

export function DownloadsList({
  capabilities,
  org,
  address,
  archived,
  codeMode,
  query,
  title,
  downloads,
}: Pick<DownloadsProps, "query" | "title" | "downloads"> & {
  readonly capabilities: Capabilities<ListCapability>;
  readonly org: string;
  readonly address: string;
  readonly archived: boolean;
  readonly codeMode: boolean;
}) {
  const filter =
    query.download == null ? (title == null ? null : `The downloads of the video ${title}`) : "One download";
  return (
    <>
      {filter != null && <Filter capabilities={capabilities} org={org} address={address} text={filter} />}
      {downloads.items.length === 0 ? (
        <Empty
          title="No download yet"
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
                <DownloadItem
                  key={row.id}
                  capabilities={capabilities}
                  org={org}
                  address={address}
                  archived={archived}
                  codeMode={codeMode}
                  query={query}
                  row={row}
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
            "/{org}/actions/downloads/show",
            { org },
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
