// The tables of the Install Admin Panel: the organizations, with the picker of the owner of each one, and the people of the
// install. On a phone, the facts of a row are below its name.
import type { Capabilities } from "@beff/diy";
import { Combobox, LayerCard, Table } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Face } from "./face.tsx";
import { Filled } from "./filled.tsx";
import type { InstallOrgRow, InstallPersonRow, PersonChoice } from "./generated/contract.ts";
import { LocalTime } from "./local-time.tsx";
import { Marked } from "./marked.tsx";
import { PageLink } from "./page-link.tsx";
import { type CloudStrings, counted } from "./ui-catalog/index.ts";

/** A cell of a fact. A phone has the fact below the name. */
const FACT = "upto640:hidden";
/** The facts below the name, on a phone. */
const BELOW = "mt-1 hidden flex-col gap-0.5 upto640:flex";

/** The owner of an organization. After the choice of another person, a dialog asks one time. */
function OwnerPicker({
  capabilities,
  strings,
  org: { name, address, owner },
  people,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: InstallOrgRow;
  readonly people: readonly PersonChoice[];
}) {
  const { url } = usePage();
  const change = useAction(capabilities, "/-/install-admin-panel/actions/organizations/owner", {});
  const [chosen, setChosen] = useState<PersonChoice | null | undefined>(null);
  const [asks, setAsks] = useState(false);
  return (
    <>
      <Combobox
        items={people}
        value={owner}
        onValueChange={(next: PersonChoice | null | undefined) => {
          if (next == null || next.id === owner?.id) return;
          setChosen(next);
          setAsks(true);
        }}
        itemToStringLabel={({ email }: PersonChoice) => email}
        isItemEqualToValue={(one: PersonChoice, other: PersonChoice) => one.id === other.id}
      >
        <Combobox.TriggerValue
          aria-label={fill(strings.panel.ownerOf, { org: name })}
          placeholder={strings.panel.noOwner}
          className="h-auto min-h-9 w-full py-1.5"
        >
          {(shown: PersonChoice | null | undefined) => (
            <span className="text-left whitespace-normal wrap-anywhere">{shown?.email ?? strings.panel.noOwner}</span>
          )}
        </Combobox.TriggerValue>
        <Combobox.Content>
          <Combobox.Input aria-label={strings.people.search} placeholder={strings.people.search} />
          <Combobox.Empty>{strings.panel.noPersonFound}</Combobox.Empty>
          <Combobox.List>
            {(person: PersonChoice) => (
              <Combobox.Item key={person.id} value={person}>
                {person.email}
              </Combobox.Item>
            )}
          </Combobox.List>
        </Combobox.Content>
      </Combobox>
      <AskDialog
        strings={strings}
        title={fill(strings.panel.changeOwnerTitle, { org: name })}
        action={strings.panel.changeOwner}
        tone="destructive"
        pending={change.pending}
        open={asks}
        onOpenChange={setAsks}
        onConfirm={() => {
          if (chosen == null) return;
          void change.submit(
            { org: address, person: chosen.id, back: url },
            { preserveScroll: true, preserveState: true, onSuccess: () => setAsks(false) },
          );
        }}
      >
        <span className="wrap-anywhere">
          {owner == null
            ? fill(strings.panel.firstOwner, { email: chosen?.email ?? "" })
            : fill(strings.panel.nextOwner, { email: chosen?.email ?? "", was: owner.email })}
        </span>
      </AskDialog>
    </>
  );
}

/** The name of an organization is a link only for a member of it. */
export function OrgsTable({
  capabilities,
  strings,
  orgs,
  people,
  words,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly orgs: readonly InstallOrgRow[];
  /** The people who can be an owner. */
  readonly people: readonly PersonChoice[];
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
          <col className={`w-[320px] ${FACT}`} />
          <col className={`w-[104px] ${FACT}`} />
          <col className={`w-[104px] ${FACT}`} />
        </colgroup>
        <Table.Header className={FACT}>
          <Table.Row>
            <Table.Head>{strings.names.name}</Table.Head>
            <Table.Head>{strings.names.address}</Table.Head>
            <Table.Head>{strings.panel.owner}</Table.Head>
            <Table.Head className="text-right">{strings.panel.members}</Table.Head>
            <Table.Head className="text-right">{strings.home.projects}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {orgs.map((org) => {
            const { name, address, members, projects, href } = org;
            const title = <Marked text={name} words={words} />;
            const owner = <OwnerPicker capabilities={capabilities} strings={strings} org={org} people={people} />;
            return (
              <Table.Row key={address}>
                <Table.Cell className="font-semibold wrap-anywhere text-kumo-strong">
                  {href == null ? (
                    title
                  ) : (
                    <PageLink capabilities={capabilities} href={href}>
                      {title}
                    </PageLink>
                  )}
                  <div className={`${BELOW} font-normal text-kumo-default`}>
                    <Marked text={address} words={words} />
                    <span>
                      {counted(strings.panel.memberCount, members, strings)} ·{" "}
                      {counted(strings.panel.projectCount, projects, strings)}
                    </span>
                    <span className="mt-2 font-semibold text-kumo-strong">{strings.panel.owner}</span>
                    {owner}
                  </div>
                </Table.Cell>
                <Table.Cell className={`wrap-anywhere ${FACT}`}>
                  <Marked text={address} words={words} />
                </Table.Cell>
                <Table.Cell className={FACT}>{owner}</Table.Cell>
                <Table.Cell className={`text-right tabular-nums ${FACT}`}>
                  {members.toLocaleString(strings.language)}
                </Table.Cell>
                <Table.Cell className={`text-right tabular-nums ${FACT}`}>
                  {projects.toLocaleString(strings.language)}
                </Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}

export function PeopleTable({
  capabilities,
  strings,
  people,
  words,
}: {
  readonly strings: CloudStrings;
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
            <Table.Head>{strings.people.email}</Table.Head>
            <Table.Head>{strings.panel.orgs}</Table.Head>
            <Table.Head>{strings.panel.lastSignIn}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {people.map(({ id, email, orgs, lastSignIn }) => {
            const names =
              orgs.length === 0 ? strings.panel.noneOfOrgs : <Marked text={orgs.join(", ")} words={words} />;
            const last =
              lastSignIn == null ? (
                strings.panel.notKnown
              ) : (
                <LocalTime capabilities={capabilities} strings={strings} time={lastSignIn} />
              );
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
                        <span>
                          <Filled text={strings.panel.fact} parts={{ name: strings.panel.orgs, value: names }} />
                        </span>
                        <span>
                          <Filled text={strings.panel.fact} parts={{ name: strings.panel.lastSignIn, value: last }} />
                        </span>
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
