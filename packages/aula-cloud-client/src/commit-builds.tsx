// The card Builds of the page of a commit: one row for each attempt, the newest first.
import type { Capabilities } from "@beff/diy";
import { Table } from "@cloudflare/kumo";
import { InertiaLink, navigate } from "aula-inertia/react";
import { usePage } from "@inertiajs/react";

import { BuildStart, BuildTime, PlaceOnPhone } from "./builds-table.tsx";
import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { CommitBuild } from "./generated/contract.ts";
import { BuildStateLabel, WarningBadge } from "./git-parts.tsx";
import { plural } from "./page-texts.ts";
import { RowsPart } from "./part.tsx";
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
  const { space, address, commit, n, warningCount, errors } = build;
  const link = {
    to: "/{space}/projects/{address}/builds/{commit}/{n}",
    params: { space, address, commit, n },
  } as const;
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
          <BuildStateLabel
            capabilities={capabilities}
            space={space}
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
            {warningCount > 0 && <WarningBadge count={warningCount} />}
          </span>
          {note != null && note !== "" && <span>{note}</span>}
          {errors.length > 1 && <span>And {plural(errors.length - 1, "more error", "more errors")}</span>}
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
  space,
  address,
  commit,
  builds,
  retryable,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability | ClipboardCapability>;
  readonly space: string;
  readonly address: string;
  readonly commit: string;
  /** The newest first. */
  readonly builds: readonly CommitBuild[];
  readonly retryable: boolean;
}) {
  const { url } = usePage();
  const newest = builds[0];
  // An old commit with no build cannot get one.
  if (newest == null && !retryable) return null;
  return (
    <RowsPart
      title="Builds"
      count={builds.length > 1 ? plural(builds.length, "attempt", "attempts") : null}
      action={
        !retryable ? null : (
          <span className="flex items-center gap-1">
            {newest?.state === "failed" && (
              <AskAgent capabilities={capabilities} prompt={buildPrompt(newest, newest.errors)} place="card" />
            )}
            <RetryButton
              capabilities={capabilities}
              space={space}
              address={address}
              commit={commit}
              back={url}
              size="sm"
              quiet
            />
          </span>
        )
      }
    >
      {newest != null && (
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
      )}
    </RowsPart>
  );
}
