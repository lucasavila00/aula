// The downloads of a project, which are the MP4 files of its videos: the list of the Downloads tab.
import type { Capabilities } from "@beff/diy";
import { LayerCard, LinkButton, Table } from "@cloudflare/kumo";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";

import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { DownloadRow, DownloadsProps, Right } from "./generated/contract.ts";
import { RunLink, RunStateLabel, StateIcon, StateLabel } from "./git-parts.tsx";
import { EmptyList } from "./list-head.tsx";
import { LocalDay, LocalTime } from "./local-time.tsx";
import { Marked } from "./marked.tsx";
import { PageAfterControls } from "./page-controls.tsx";
import { AskAgent } from "./prompt-dialog.tsx";
import { downloadPrompt } from "./prompts.ts";
import { actorOf, isActive } from "./page-texts.ts";
import { ReloadPage } from "./reload-page.tsx";
import { RetryButton } from "./retry-button.tsx";
import { PageLink } from "./page-link.tsx";
import { inQuery, type ListSearch, type useServerList } from "./use-list-search.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

type ListCapability = CloudInertiaCapability | CalendarCapability | ClipboardCapability;

const isWaiting = ({ state }: DownloadRow): boolean => state.kind === "run" && isActive(state);

/** The state of a download: that of its newest run, or of its file, with Download, or with Retry and Ask agent. Code mode
 * adds the run. */
function DownloadStateCell({
  capabilities,
  strings,
  org,
  address,
  rights,
  codeMode,
  row,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<ListCapability>;
  readonly org: string;
  readonly address: string;
  readonly rights: readonly Right[];
  readonly codeMode: boolean;
  readonly row: DownloadRow;
}) {
  const { url } = usePage();
  const { run, state, title } = row;
  return (
    <div className="flex flex-col items-start gap-1.5">
      {state.kind === "run" && !codeMode ? (
        <StateLabel
          capabilities={capabilities}
          strings={strings}
          words={strings.states.videos}
          state={state.state}
          percent={state.percent}
        />
      ) : state.kind === "run" ? (
        <span className="flex flex-wrap items-center gap-x-1.5">
          <RunStateLabel
            capabilities={capabilities}
            strings={strings}
            org={org}
            address={address}
            run={{ ...state, run }}
            link={false}
          />
          <span aria-hidden="true">·</span>
          <RunLink capabilities={capabilities} strings={strings} run={{ org, address, run }} />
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
          <span className="text-kumo-subtle">
            until <LocalDay capabilities={capabilities} strings={strings} time={state.until} />
          </span>
        </span>
      )}
      {!isWaiting(row) && state.kind !== "ready" && rights.includes("export") && (
        <span className="flex flex-wrap items-center gap-2">
          <RetryButton
            strings={strings}
            capabilities={capabilities}
            org={org}
            run={run}
            label={`Retry the file of ${title}`}
            back={url}
          />
          {state.kind === "run" && state.state === "failed" && (
            <AskAgent
              capabilities={capabilities}
              strings={strings}
              prompt={downloadPrompt(strings, { org, address }, row)}
              place="state"
            />
          )}
        </span>
      )}
    </div>
  );
}

/** One download. On a phone, its version, options, person and time are under the title of its video. */
function DownloadItem({
  capabilities,
  strings,
  org,
  address,
  rights,
  codeMode,
  words,
  row,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<ListCapability>;
  readonly org: string;
  readonly address: string;
  readonly rights: readonly Right[];
  readonly codeMode: boolean;
  /** The words of the search. */
  readonly words: ListSearch["words"];
  readonly row: DownloadRow;
}) {
  const time = <LocalTime capabilities={capabilities} strings={strings} time={row.askedAt} />;
  const version = <Marked text={row.version} words={words} />;
  const options = <Marked text={row.options} words={words} />;
  const person = <Marked text={actorOf(strings, row)} words={words} />;
  return (
    <Table.Row className="align-top">
      <Table.Cell className="wrap-anywhere">
        <PageLink capabilities={capabilities} href={row.link} className="font-medium text-kumo-strong">
          <Marked text={row.title} words={words} />
        </PageLink>
        {codeMode && <span className="block text-kumo-subtle">Download {row.id}</span>}
        <span className="mt-1 hidden flex-col gap-0.5 text-kumo-subtle upto640:flex">
          <span>{version}</span>
          <span>{options}</span>
          <span>{person}</span>
          {time}
        </span>
      </Table.Cell>
      <Table.Cell className="wrap-anywhere upto640:hidden">{version}</Table.Cell>
      <Table.Cell className="upto640:hidden">{options}</Table.Cell>
      <Table.Cell className="wrap-anywhere upto640:hidden">
        <span className="block">{person}</span>
        <span className="text-kumo-subtle">{time}</span>
      </Table.Cell>
      <Table.Cell>
        <DownloadStateCell
          capabilities={capabilities}
          strings={strings}
          codeMode={codeMode}
          org={org}
          address={address}
          rights={rights}
          row={row}
        />
      </Table.Cell>
    </Table.Row>
  );
}

/** The link to all the downloads, when the list has only the download of the query. */
function OneDownload({
  capabilities,
  org,
  address,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
}) {
  return (
    <p className="m-0 flex flex-wrap gap-x-3 gap-y-1">
      <PageLink capabilities={capabilities} to="/{org}/projects/{address}/downloads" params={{ org, address }}>
        Show all the downloads
      </PageLink>
    </p>
  );
}

export function DownloadsList({
  capabilities,
  strings,
  org,
  address,
  rights,
  codeMode,
  list: { search, onCursor },
  downloads,
}: Pick<DownloadsProps, "downloads"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<ListCapability>;
  readonly org: string;
  readonly address: string;
  readonly rights: readonly Right[];
  readonly codeMode: boolean;
  readonly list: Pick<ReturnType<typeof useServerList>, "search" | "onCursor">;
}) {
  const { url } = usePage();
  return (
    <>
      {inQuery(url, "download") != null && <OneDownload capabilities={capabilities} org={org} address={address} />}
      {downloads.items.length === 0 ? (
        <EmptyList
          strings={strings}
          search={search}
          title="No download yet"
          description="To get one, press Download on the page of a video."
        />
      ) : (
        <LayerCard>
          <Table layout="fixed">
            <colgroup>
              <col />
              <col className="w-[120px] upto640:hidden" />
              <col className="w-[170px] upto640:hidden" />
              <col className="w-[200px] upto640:hidden" />
              <col className="w-[240px] upto640:w-[176px]" />
            </colgroup>
            <Table.Header>
              <Table.Row>
                <Table.Head>Video</Table.Head>
                <Table.Head className="upto640:hidden">Version</Table.Head>
                <Table.Head className="upto640:hidden">Options</Table.Head>
                <Table.Head className="upto640:hidden">Asked by</Table.Head>
                <Table.Head>State</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {downloads.items.map((row) => (
                <DownloadItem
                  key={row.id}
                  capabilities={capabilities}
                  strings={strings}
                  org={org}
                  address={address}
                  rights={rights}
                  codeMode={codeMode}
                  words={search.words}
                  row={row}
                />
              ))}
            </Table.Body>
          </Table>
        </LayerCard>
      )}
      <PageAfterControls strings={strings} page={downloads} onCursor={onCursor} />
      {downloads.items.some(isWaiting) && <ReloadPage every="building" only={["downloads"]} />}
    </>
  );
}
