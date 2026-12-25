// The card Builds of the page of a commit: one row for each attempt, the newest first.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Table } from "@cloudflare/kumo";
import { Link as InertiaLink, navigate } from "aula-inertia/react";
import { usePage } from "@inertiajs/react";

import { BuildStart, BuildTime, PlaceOnPhone } from "./builds-table.tsx";
import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { CommitBuild } from "./generated/contract.ts";
import { BuildState, WarningCount } from "./git-parts.tsx";
import { plural } from "./page-texts.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { buildPrompt } from "./prompts.ts";
import { RetryButton } from "./retry-button.tsx";

/** One attempt. On a phone, its start and its duration are under its name. */
function Attempt({
  capabilities,
  build,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly build: CommitBuild;
}) {
  const { address, commit, n, warningCount, errors } = build;
  const link = { to: "/projects/{address}/builds/{commit}/{n}", params: { address, commit, n } } as const;
  const note = build.state === "running" ? build.step : build.error;
  const start = (
    <>
      <span>
        <BuildStart capabilities={capabilities} build={build} />
      </span>
      <BuildTime build={build} />
    </>
  );
  return (
    <Table.Row className="cursor-pointer align-top hover:bg-kumo-tint" onClick={() => navigate(capabilities, link)}>
      <Table.Cell>
        <div className="flex h-5 items-center">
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
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <InertiaLink
              capabilities={capabilities}
              {...link}
              className="font-medium text-kumo-strong hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              Attempt {String(n)}
            </InertiaLink>
            {warningCount > 0 && <WarningCount count={warningCount} />}
          </span>
          {note != null && note !== "" && <span>{note}</span>}
          {errors > 1 && <span>And {plural(errors - 1, "more error", "more errors")}</span>}
          <PlaceOnPhone build={build} />
          <div className="hidden flex-wrap items-center gap-x-2 gap-y-1 upto640:flex">{start}</div>
        </div>
      </Table.Cell>
      <Table.Cell className="upto640:hidden">
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-right wrap-anywhere text-kumo-subtle">
          {start}
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

export function CommitBuilds({
  capabilities,
  address,
  branch,
  commit,
  builds,
  retryable,
  archived,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability | ClipboardCapability>;
  readonly address: string;
  readonly branch: string;
  readonly commit: string;
  /** The newest first. */
  readonly builds: readonly CommitBuild[];
  readonly retryable: boolean;
  readonly archived: boolean;
}) {
  const { url } = usePage();
  const newest = builds[0];
  // An old commit with no build cannot get one.
  if (newest == null && (archived || !retryable)) return null;
  return (
    <section aria-label="Builds">
      <LayerCard>
        <LayerCard.Secondary className="flex items-center gap-2">
          <h2 className="m-0 flex-1 text-[14px] leading-5 font-medium text-kumo-strong">
            Builds
            {builds.length > 1 && (
              <span className="ml-2 font-normal text-kumo-subtle">{plural(builds.length, "attempt", "attempts")}</span>
            )}
          </h2>
          {!archived && (
            <span className="-my-1.5 -mr-2 flex items-center gap-1">
              {newest?.state === "failed" && (
                <AskAgent capabilities={capabilities} prompt={buildPrompt({ address, branch }, newest)} named />
              )}
              <RetryButton
                capabilities={capabilities}
                address={address}
                commit={commit}
                back={url}
                retryable={retryable}
                size="sm"
                quiet
              />
            </span>
          )}
        </LayerCard.Secondary>
        {newest != null && (
          <LayerCard.Primary className="p-0">
            <Table layout="fixed" aria-label="Builds">
              <colgroup>
                <col className="w-[136px] upto640:w-[44px]" />
                <col />
                <col className="w-[32%] upto640:hidden" />
              </colgroup>
              <Table.Body>
                {builds.map((build) => (
                  <Attempt key={build.id} capabilities={capabilities} build={build} />
                ))}
              </Table.Body>
            </Table>
          </LayerCard.Primary>
        )}
      </LayerCard>
    </section>
  );
}
