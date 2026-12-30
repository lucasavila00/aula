// The tables of the Install Admin Panel: the organizations and the people of the install. They only show. On a phone, the facts of
// a row are below its name.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Table } from "@cloudflare/kumo";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Face } from "./face.tsx";
import type { InstallOrgRow, InstallPersonRow } from "./generated/contract.ts";
import { LinkRow, RowLink } from "./link-row.tsx";
import { LocalTime } from "./local-time.tsx";
import { Marked } from "./marked.tsx";
import { plural } from "./page-texts.ts";

/** A cell of a fact. A phone has the fact below the name. */
const FACT = "upto640:hidden";
/** The facts below the name, on a phone. */
const BELOW = "mt-1 hidden flex-col gap-0.5 upto640:flex";

/** The name of an organization is a link only for a member of it. */
export function OrgsTable({
  capabilities,
  orgs,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly orgs: readonly InstallOrgRow[];
  /** The words of the search. */
  readonly words: readonly string[];
}) {
  return (
    <LayerCard>
      {/* Fixed columns: they stay while a person types. */}
      <Table layout="fixed">
        <colgroup>
          <col />
          <col className={FACT} />
          <col className={`w-[120px] ${FACT}`} />
          <col className={`w-[120px] ${FACT}`} />
        </colgroup>
        <Table.Header className={FACT}>
          <Table.Row>
            <Table.Head>Name</Table.Head>
            <Table.Head>Address</Table.Head>
            <Table.Head className="text-right">Members</Table.Head>
            <Table.Head className="text-right">Projects</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {orgs.map(({ name, address, members, projects, href }) => {
            const title = <Marked text={name} words={words} />;
            return (
              <LinkRow key={address} as="tr">
                <Table.Cell className="font-medium wrap-anywhere text-kumo-strong">
                  {href == null ? (
                    title
                  ) : (
                    <RowLink capabilities={capabilities} href={href}>
                      {title}
                    </RowLink>
                  )}
                  <div className={`${BELOW} font-normal text-kumo-default`}>
                    <Marked text={address} words={words} />
                    <span>
                      {plural(members, "member", "members")} · {plural(projects, "project", "projects")}
                    </span>
                  </div>
                </Table.Cell>
                <Table.Cell className={`wrap-anywhere ${FACT}`}>
                  <Marked text={address} words={words} />
                </Table.Cell>
                <Table.Cell className={`text-right tabular-nums ${FACT}`}>{members.toLocaleString("en")}</Table.Cell>
                <Table.Cell className={`text-right tabular-nums ${FACT}`}>{projects.toLocaleString("en")}</Table.Cell>
              </LinkRow>
            );
          })}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}

export function PeopleTable({
  capabilities,
  people,
  words,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
  readonly people: readonly InstallPersonRow[];
  /** The words of the search. */
  readonly words: readonly string[];
}) {
  return (
    <LayerCard>
      <Table layout="fixed">
        <colgroup>
          <col className="w-1/2 upto640:w-auto" />
          <col className={FACT} />
          <col className={`w-[150px] ${FACT}`} />
        </colgroup>
        <Table.Header className={FACT}>
          <Table.Row>
            <Table.Head>Email</Table.Head>
            <Table.Head>Organizations</Table.Head>
            <Table.Head>Last sign-in</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {people.map(({ id, email, orgs, lastSignIn }) => {
            const names = orgs.length === 0 ? "None" : <Marked text={orgs.join(", ")} words={words} />;
            const last = lastSignIn == null ? "Not known" : <LocalTime capabilities={capabilities} time={lastSignIn} />;
            return (
              <Table.Row key={id}>
                <Table.Cell>
                  <div className="flex items-center gap-3 upto640:items-start">
                    <Face email={email} agent={false} size={28} />
                    <div className="min-w-0 wrap-anywhere">
                      <span className="font-semibold text-kumo-strong">
                        <Marked text={email} words={words} />
                      </span>
                      <div className={BELOW}>
                        <span>Organizations: {names}</span>
                        <span>Last sign-in: {last}</span>
                      </div>
                    </div>
                  </div>
                </Table.Cell>
                <Table.Cell className={`wrap-anywhere ${FACT}`}>{names}</Table.Cell>
                <Table.Cell className={FACT}>{last}</Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
