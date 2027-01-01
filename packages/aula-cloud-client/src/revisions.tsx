// The revisions of a draft: the number of one with the state of its videos, the list of all of them, and the line of a page
// that says which one it shows. A revision is one push to the draft. Code mode adds its commit and its run.
import type { Capabilities } from "@beff/diy";
import { Badge, LayerCard } from "@cloudflare/kumo";
import { fill } from "aula-ui/ui-catalog";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Person } from "./done-by.tsx";
import { FactsLine } from "./facts-line.tsx";
import type { BranchProps, Check, Revision, ShownRevision } from "./generated/contract.ts";
import { CommitRef, runOfCheck, RunStateLabel, StateLabel } from "./git-parts.tsx";
import { LocalTime } from "./local-time.tsx";
import { ListRow, RowPart } from "./link-row.tsx";
import { PageButton } from "./page-button.tsx";
import { buildState, isActive } from "./page-texts.ts";
import { ReloadPage } from "./reload-page.tsx";
import { StateBanner } from "./state-banner.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The number of a revision, with a mark on the newest one of its draft. */
function RevisionNumber({
  strings,
  number,
  newest,
}: {
  readonly strings: CloudStrings;
  readonly number: number;
  readonly newest: boolean;
}) {
  return (
    <>
      <span className="tabular-nums">{fill(strings.draft.revision, { number })}</span>
      {newest && <Badge variant="outline">{strings.draft.newest}</Badge>}
    </>
  );
}

/** A revision and the state of its videos: "Revision 5", then "Ready". In code mode the state is that of its run, and opens it. */
export function RevisionState({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  number,
  newest,
  check,
  ended,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly number: number;
  /** Whether it has the mark of the newest one. A list of drafts has only newest ones, with no mark. */
  readonly newest: boolean;
  readonly check: Check | null | undefined;
  /** The server starts no build of it: it is not the newest one, or the draft is closed. */
  readonly ended: boolean;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap">
      <RevisionNumber strings={strings} number={number} newest={newest} />
      {codeMode ? (
        <RowPart>
          <RunStateLabel
            capabilities={capabilities}
            strings={strings}
            org={org}
            address={address}
            run={runOfCheck(check)}
            link
          />
        </RowPart>
      ) : (
        <StateLabel
          capabilities={capabilities}
          strings={strings}
          words={strings.states.videos}
          state={buildState(check, ended)}
        />
      )}
    </span>
  );
}

/** The tab Revisions of a draft, the newest one first. A ready one opens its videos. */
export function Revisions({
  capabilities,
  strings,
  codeMode,
  draft: { org, address, branch, newest, older },
  ended,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "org" | "address" | "branch" | "newest" | "older">;
  /** The draft is closed. */
  readonly ended: boolean;
}) {
  const row = ({ number, subject, author, time, check, video, commit }: Revision) => {
    const isNewest = number === newest.number;
    return (
      <ListRow key={number} className="flex items-center gap-4 upto640:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium text-kumo-strong">
            <RevisionState
              capabilities={capabilities}
              strings={strings}
              codeMode={codeMode}
              org={org}
              address={address}
              number={number}
              newest={isNewest}
              check={check}
              ended={ended || !isNewest}
            />
          </span>
          <span className="wrap-anywhere">{subject}</span>
          <div className="text-[13px]">
            <FactsLine
              facts={[
                { id: "author", fact: <Person email={author} /> },
                {
                  id: "time",
                  fact: <LocalTime capabilities={capabilities} strings={strings} time={time} />,
                },
                ...(commit == null
                  ? []
                  : [
                      {
                        id: "commit",
                        fact: (
                          <CommitRef
                            capabilities={capabilities}
                            org={org}
                            address={address}
                            branch={branch}
                            commit={commit}
                          />
                        ),
                      },
                    ]),
              ]}
            />
          </div>
        </div>
        {video != null && (
          <PageButton
            capabilities={capabilities}
            variant="secondary"
            href={video}
            aria-label={fill(strings.draft.watchRevision, { number })}
          >
            {strings.draft.watch}
          </PageButton>
        )}
      </ListRow>
    );
  };
  return (
    <section aria-label={strings.draft.revisions} className="max-w-[880px]">
      <LayerCard render={<ol />}>{[newest, ...older].map(row)}</LayerCard>
    </section>
  );
}

/** Which revision a page of the videos of a draft shows, and whether a newer one is ready. The page learns of a newer revision
 * with no reload of the person, and it never changes the video that plays. */
export function ShownRevisionLine({
  capabilities,
  strings,
  revision: { number, newest, state, ready },
  ended,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly revision: ShownRevision;
  /** The draft is not open: no newer revision comes. */
  readonly ended: boolean;
}) {
  const now = state ?? (ended ? "none" : "queued");
  const active = isActive({ state: now });
  const reload = ended ? null : (
    <ReloadPage key={String(active)} every={active ? "building" : "draft"} only={["bar"]} />
  );
  if (number === newest) {
    return (
      <>
        <p role="status" className="m-0 flex items-center gap-2 text-kumo-subtle">
          <RevisionNumber strings={strings} number={number} newest />
        </p>
        {reload}
      </>
    );
  }
  return (
    <>
      <StateBanner
        tone="default"
        building={active}
        action={
          ready == null ? null : (
            <PageButton capabilities={capabilities} variant="secondary" size="sm" href={ready.link}>
              {fill(strings.draft.watchRevision, { number: ready.number })}
            </PageButton>
          )
        }
      >
        <span className="font-medium">{fill(strings.draft.thisIs, { number, newest })}</span>{" "}
        {now === "passed"
          ? fill(strings.draft.revisionReady, { number: newest })
          : `${fill(strings.notReady[now], { of: fill(strings.notReady.revision, { number: newest }) })}.`}
      </StateBanner>
      {reload}
    </>
  );
}
