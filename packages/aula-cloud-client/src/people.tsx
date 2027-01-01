// The page People of an organization: the button Add person with its dialog, and the table of the members.
import type { Capabilities } from "@beff/diy";
import { Autocomplete, Button, DropdownMenu, LayerCard, Select, Table } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { useRef, useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CalendarCapability, CloudInertiaCapability, FetchCapability } from "./capabilities.ts";
import { DoneByLine } from "./done-by.tsx";
import { Face } from "./face.tsx";
import { FormDialog } from "./form-dialog.tsx";
import { addMemberErrorsParser, knownEmailsParser, type PersonRow, type Role } from "./generated/contract.ts";
import { jsonAt } from "./json-answer.ts";
import { Marked } from "./marked.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { textOfRefusal } from "./refusals.ts";
import { SaveSelect } from "./save-select.tsx";
import { type ListSearch, withQuery } from "./use-list-search.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

type OrgProps = {
  /** The address of the organization. */
  readonly org: string;
};

/** The roles that an organization admin gives, in the order of the select. */
const given = ({ roles: { reader, writer, admin } }: CloudStrings) => ({ reader, writer, admin });

/** The role has its own column, and is below the email on a phone. */
const BESIDE = "upto640:hidden";
const BELOW = "mt-1 hidden upto640:block";

export function AddPerson({
  capabilities,
  strings,
  org,
  knownEmails,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | FetchCapability>;
  /** The link of the emails that the field suggests. */
  readonly knownEmails: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const add = useAction(capabilities, "/{org}/actions/people/add", { org });
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [suggested, setSuggested] = useState<readonly string[]>([]);
  const [listOpen, setListOpen] = useState(false);
  /** The text of the newest question for emails: an answer to an older one changes nothing. */
  const asked = useRef("");
  const [role, setRole] = useState<keyof ReturnType<typeof given>>("reader");
  const [error, setError] = useState<string | null | undefined>(null);

  /** Suggests the emails that have `text`. The field works with no suggestion too, so a failed question shows nothing. */
  const suggest = async (text: string): Promise<void> => {
    asked.current = text;
    if (text === "") {
      setSuggested([]);
      return;
    }
    const got = await jsonAt(capabilities, withQuery(knownEmails, { q: text }));
    if (asked.current !== text) return;
    setSuggested(got._tag === "Left" ? [] : knownEmailsParser.parse(got.right).emails);
  };
  const write = (text: string): void => {
    setEmail(text);
    setError(null);
  };
  const change = (next: boolean): void => {
    setOpen(next);
    write("");
    void suggest("");
    setRole("reader");
  };
  const submit = (): void => {
    void add.submit(
      { email, role, q: null },
      {
        onSuccess: () => change(false),
        onError: (refused) => {
          setError(textOfRefusal(strings, addMemberErrorsParser.parse(refused).email));
          field.current?.focus();
        },
      },
    );
  };
  return (
    <>
      <Button variant="primary" size="lg" onClick={() => change(true)}>
        {strings.people.addPerson}
      </Button>
      <FormDialog
        strings={strings}
        title={strings.people.addTitle}
        action={strings.people.add}
        pending={add.pending}
        open={open}
        onOpenChange={change}
        field={field}
        onSubmit={submit}
      >
        <Autocomplete
          label={strings.people.email}
          items={suggested}
          // The server finds the emails.
          filter={null}
          // An open list hides the rest of the dialog from a screen reader, also when it has no email.
          open={listOpen && suggested.length > 0}
          onOpenChange={setListOpen}
          value={email}
          onValueChange={(text, { reason }) => {
            write(text);
            void suggest(reason === "item-press" ? "" : text);
          }}
          readOnly={add.pending}
          {...(error == null ? {} : { error })}
        >
          <Autocomplete.InputGroup
            ref={field}
            type="email"
            name="email"
            // An answer that comes later does not open the list over the next field.
            onBlur={() => {
              asked.current = "";
            }}
          />
          <Autocomplete.Content>
            <Autocomplete.List>
              {(known: string) => (
                <Autocomplete.Item key={known} value={known}>
                  <span className="wrap-anywhere">{known}</span>
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Content>
        </Autocomplete>
        <Select
          label={strings.people.role}
          className="w-full"
          items={given(strings)}
          value={role}
          disabled={add.pending}
          onValueChange={(next) => {
            if (next != null) setRole(next);
          }}
        />
      </FormDialog>
    </>
  );
}

/** Removes the member, after a question. */
function RemoveDialog({
  capabilities,
  strings,
  org,
  orgName,
  person: { id, email },
  open,
  onOpenChange,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly orgName: string;
  readonly person: { readonly id: string; readonly email: string };
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const remove = useAction(capabilities, "/{org}/actions/people/remove", { org });
  return (
    <AskDialog
      strings={strings}
      title={fill(strings.people.removeTitle, { email })}
      action={strings.people.remove}
      tone="destructive"
      pending={remove.pending}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={() => void remove.submit({ person: id, back: url }, { preserveScroll: true })}
    >
      {fill(strings.people.removeMeans, { org: orgName })}
    </AskDialog>
  );
}

/** A person of the list, with the select of their role and the menu to take them out. Only a transfer changes the owner. */
function PersonItem({
  capabilities,
  strings,
  org,
  orgName,
  person: { id, email, role, roleSet, removable },
  search: { words, shown },
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly orgName: string;
  readonly person: PersonRow;
  readonly search: ListSearch;
}) {
  const [asks, setAsks] = useState(false);
  const change = useAction(capabilities, "/{org}/actions/people/role", { org });
  const give = (next: Role): void => {
    void change.submit(
      { person: id, role: next, q: shown === "" ? null : shown },
      { preserveScroll: true, preserveState: true },
    );
  };
  const controls = (
    <>
      <div className="flex items-start gap-2">
        {role === "owner" ? (
          <span className="font-medium">{strings.roles.owner}</span>
        ) : (
          <div className="min-w-0 flex-1">
            <SaveSelect
              label={fill(strings.people.roleOf, { email })}
              width="w-28"
              items={given(strings)}
              value={role}
              pending={change.pending}
              onSave={give}
            />
          </div>
        )}
        {removable && (
          <span className="ml-auto flex-none">
            <MoreMenu label={fill(strings.people.more, { email })}>
              <DropdownMenu.Item variant="danger" onClick={() => setAsks(true)}>
                {strings.people.remove}
              </DropdownMenu.Item>
            </MoreMenu>
          </span>
        )}
      </div>
      {roleSet != null && (
        <div className="mt-1 max-w-80 text-kumo-subtle">
          <DoneByLine capabilities={capabilities} strings={strings} what="set" by={roleSet} />
        </div>
      )}
    </>
  );
  return (
    <Table.Row>
      <Table.Cell>
        <div className="flex items-center gap-3 upto640:items-start">
          <Face email={email} agent={false} size={28} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 upto640:min-h-7">
              <span className="min-w-0 font-semibold wrap-anywhere text-kumo-strong">
                <Marked text={email} words={words} />
              </span>
            </div>
            <div className={BELOW}>{controls}</div>
          </div>
        </div>
        <RemoveDialog
          capabilities={capabilities}
          strings={strings}
          org={org}
          orgName={orgName}
          person={{ id, email }}
          open={asks}
          onOpenChange={setAsks}
        />
      </Table.Cell>
      <Table.Cell className={BESIDE}>{controls}</Table.Cell>
    </Table.Row>
  );
}

export function MembersTable({
  capabilities,
  strings,
  org,
  orgName,
  people,
  search,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly orgName: string;
  readonly people: readonly PersonRow[];
  readonly search: ListSearch;
}) {
  return (
    <LayerCard>
      {/* Fixed columns: they stay while a person types. */}
      <Table layout="fixed">
        <colgroup>
          <col />
          <col className={`w-[336px] ${BESIDE}`} />
        </colgroup>
        <Table.Header className={BESIDE}>
          <Table.Row>
            <Table.Head>{strings.people.email}</Table.Head>
            <Table.Head>{strings.people.role}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {people.map((person) => (
            <PersonItem
              key={person.id}
              capabilities={capabilities}
              strings={strings}
              org={org}
              orgName={orgName}
              person={person}
              search={search}
            />
          ))}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
