// The rows of the commits. A row has the subject, who and when, the state of the build and the hash.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Table } from "@cloudflare/kumo";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { FactsLine } from "./facts-line.tsx";
import { Person } from "./done-by.tsx";
import type { CommitRow } from "./generated/contract.ts";
import { RunStateLabel, CommitRef, runOfCheck } from "./git-parts.tsx";
import { LinkRow, RowLink, RowPart } from "./link-row.tsx";
import { LocalTime } from "./local-time.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function CommitsTable({
  capabilities,
  strings,
  label,
  org,
  address,
  branch,
  commits,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  /** The name of the table, for a screen reader. */
  readonly label: string;
  readonly org: string;
  readonly address: string;
  /** The draft whose commits these are, or `main`. */
  readonly branch: string;
  readonly commits: readonly CommitRow[];
}) {
  return (
    <LayerCard>
      <Table layout="fixed" aria-label={label}>
        <colgroup>
          <col />
          <col className="w-[240px] upto640:w-[144px]" />
        </colgroup>
        <Table.Body>
          {commits.map(({ hash, subject, author, time, check }) => {
            return (
              <LinkRow key={hash} as="tr">
                <Table.Cell>
                  <div className="flex min-w-0 flex-col items-start gap-1 wrap-anywhere">
                    <RowLink
                      capabilities={capabilities}
                      to="/{org}/projects/{address}/commits/{...branch}/{commit}"
                      params={{ org, address, branch, commit: hash }}
                    >
                      {subject}
                    </RowLink>
                    <FactsLine
                      facts={[
                        { id: "author", fact: <Person email={author} /> },
                        { id: "time", fact: <LocalTime capabilities={capabilities} strings={strings} time={time} /> },
                      ]}
                    />
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <div className="flex items-center justify-end gap-4">
                    <RowPart>
                      <RunStateLabel
                        capabilities={capabilities}
                        strings={strings}
                        org={org}
                        address={address}
                        run={runOfCheck(check)}
                        link
                        word="wide"
                      />
                    </RowPart>
                    {/* The row opens the commit. */}
                    <CommitRef
                      capabilities={capabilities}
                      org={org}
                      address={address}
                      branch={branch}
                      commit={hash}
                      link={false}
                    />
                  </div>
                </Table.Cell>
              </LinkRow>
            );
          })}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
