// The rows of the commits. A row has the subject, who and when, the state of the build and the hash.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Table } from "@cloudflare/kumo";
import { InertiaLink, navigate } from "aula-inertia/react";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { FactsLine } from "./facts-line.tsx";
import { Person } from "./done-by.tsx";
import type { CommitRow } from "./generated/contract.ts";
import { BuildStateLabel, CommitRef } from "./git-parts.tsx";
import { LocalTime } from "./local-time.tsx";

export function CommitsTable({
  capabilities,
  label,
  space,
  address,
  commits,
  codeMode,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  /** The name of the table, for a screen reader. */
  readonly label: string;
  readonly space: string;
  readonly address: string;
  readonly commits: readonly CommitRow[];
  /** Whether a row has the build and the hash. */
  readonly codeMode: boolean;
}) {
  return (
    <LayerCard>
      <Table layout="fixed" aria-label={label}>
        <colgroup>
          <col />
          {codeMode && <col className="w-[240px] upto640:w-[144px]" />}
        </colgroup>
        <Table.Body>
          {commits.map(({ hash, subject, author, time, check }) => {
            const link = {
              to: "/{space}/projects/{address}/commit/{commit}",
              params: { space, address, commit: hash },
            } as const;
            return (
              <Table.Row
                key={hash}
                className="cursor-pointer hover:bg-kumo-tint"
                onClick={() => navigate(capabilities, link)}
              >
                <Table.Cell>
                  <div className="flex min-w-0 flex-col items-start gap-1 wrap-anywhere">
                    <InertiaLink
                      capabilities={capabilities}
                      {...link}
                      className="font-medium text-kumo-strong hover:underline"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {subject}
                    </InertiaLink>
                    <FactsLine
                      facts={[
                        { id: "author", fact: <Person email={author} /> },
                        { id: "time", fact: <LocalTime capabilities={capabilities} time={time} /> },
                      ]}
                    />
                  </div>
                </Table.Cell>
                {codeMode && (
                  <Table.Cell>
                    <div className="flex items-center justify-end gap-4">
                      <BuildStateLabel
                        capabilities={capabilities}
                        space={space}
                        address={address}
                        build={check}
                        place={check?.place}
                        link
                        word="wide"
                      />
                      <CommitRef capabilities={capabilities} space={space} address={address} commit={hash} />
                    </div>
                  </Table.Cell>
                )}
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
