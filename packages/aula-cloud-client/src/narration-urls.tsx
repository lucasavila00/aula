// The list of the narration URLs. It has no URL: the server keeps only a hash of each secret.
import type { Capabilities } from "@beff/diy";
import { DropdownMenu, LayerCard, Table } from "@cloudflare/kumo";

import type { ClipboardCapability } from "./capabilities.ts";
import { DoneByLine } from "./done-by.tsx";
import type { NarrationUrl } from "./generated/contract.ts";
import { EmptyList } from "./list-head.tsx";
import { Marked } from "./marked.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { dayTime, shortTime } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { expirePrompt } from "./prompts.ts";
import type { ListSearch } from "./use-list-search.ts";

function Time({ time }: { readonly time: string }) {
  return (
    <time dateTime={time} title={shortTime(time)} className="whitespace-nowrap">
      {dayTime(time)}
    </time>
  );
}

/** The end of the last day of a URL, or who expired it before that time. */
function LastDay({ url: { expiresAt, expired, works } }: { readonly url: NarrationUrl }) {
  if (expired != null) return <DoneByLine what="Expired" by={expired} />;
  return (
    <span className="whitespace-nowrap">
      {works ? "Until " : "Expired "}
      <Time time={expiresAt} />
    </span>
  );
}

function LastUse({ time }: { readonly time: string | null | undefined }) {
  return time == null ? "Never" : <Time time={time} />;
}

const number = (count: number): string => count.toLocaleString("en");

/** The list. On a phone, each URL is one column with all its facts. */
export function NarrationUrlsList({
  capabilities,
  search,
  urls,
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly search: ListSearch;
  readonly urls: readonly NarrationUrl[];
}) {
  const { ask, dialog } = usePromptDialog(capabilities);
  if (urls.length === 0) {
    return (
      <EmptyList
        search={search}
        what="narration URL"
        title="No narration URL yet"
        description="Your agent makes one when you ask for it."
      />
    );
  }
  return (
    <LayerCard>
      {/* Fixed columns: they stay while a person types. */}
      <Table layout="fixed">
        <colgroup>
          <col />
          <col className="w-[300px] upto640:hidden" />
          <col className="w-[132px] upto640:hidden" />
          <col className="w-[120px] upto640:hidden" />
          <col className="w-[150px] upto640:hidden" />
          <col className="w-[60px]" />
        </colgroup>
        <Table.Header>
          <Table.Row>
            <Table.Head>Name</Table.Head>
            <Table.Head className="upto640:hidden">Last day</Table.Head>
            <Table.Head className="upto640:hidden">New sentences</Table.Head>
            <Table.Head className="upto640:hidden">Characters</Table.Head>
            <Table.Head className="upto640:hidden">Last use</Table.Head>
            <Table.Head>
              <span className="sr-only">Actions</span>
            </Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {urls.map((url) => (
            <Table.Row key={url.id}>
              <Table.Cell>
                <div className="font-medium wrap-anywhere text-kumo-strong">
                  <Marked text={url.name} words={search.words} />
                </div>
                <div className="flex text-kumo-subtle">
                  <DoneByLine what="Made" by={url.made} words={search.words} />
                </div>
                <div className="hidden flex-col text-kumo-subtle upto640:flex">
                  <LastDay url={url} />
                  <span>
                    New sentences: {number(url.sentences)} · Characters: {number(url.characters)}
                  </span>
                  <span>
                    Last use: <LastUse time={url.usedAt} />
                  </span>
                </div>
              </Table.Cell>
              <Table.Cell className="upto640:hidden">
                <div className="flex">
                  <LastDay url={url} />
                </div>
              </Table.Cell>
              <Table.Cell className="tabular-nums upto640:hidden">{number(url.sentences)}</Table.Cell>
              <Table.Cell className="tabular-nums upto640:hidden">{number(url.characters)}</Table.Cell>
              <Table.Cell className="upto640:hidden">
                <LastUse time={url.usedAt} />
              </Table.Cell>
              <Table.Cell>
                {url.works && (
                  <MoreMenu name={`the narration URL ${url.name}`}>
                    <DropdownMenu.Item onClick={() => ask(expirePrompt(url))}>Expire</DropdownMenu.Item>
                  </MoreMenu>
                )}
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
      {dialog}
    </LayerCard>
  );
}
