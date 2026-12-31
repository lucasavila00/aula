// The page People of an organization: the button Invite with its dialog, and the table of the members and of the people who are
// invited.
import type { Capabilities } from "@beff/diy";
import { Autocomplete, Badge, Button, DropdownMenu, LayerCard, Select, Table } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useRef, useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CalendarCapability, CloudInertiaCapability, HttpCapability } from "./capabilities.ts";
import { DoneByLine } from "./done-by.tsx";
import { Face } from "./face.tsx";
import { FormDialog } from "./form-dialog.tsx";
import { inviteErrorsParser, knownEmailsParser, type PersonRow, type Role } from "./generated/contract.ts";
import { jsonAt } from "./json-answer.ts";
import { Marked } from "./marked.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { SaveSelect } from "./save-select.tsx";
import { type ListSearch, withQuery } from "./use-list-search.ts";

type OrgProps = {
  /** The address of the organization. */
  readonly org: string;
};

/** The names of the roles that an organization admin gives, in the order of the select. */
const GIVEN = { reader: "Reader", writer: "Writer", admin: "Admin" } as const satisfies Partial<Record<Role, string>>;

/** The role has its own column, and is below the email on a phone. */
const BESIDE = "upto640:hidden";
const BELOW = "mt-1 hidden upto640:block";

export function InvitePerson({
  capabilities,
  org,
  knownEmails,
}: OrgProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability | HttpCapability>;
  /** The link of the emails that the field suggests. */
  readonly knownEmails: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const invite = useAction(capabilities, "/{org}/actions/people/invite", { org });
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [suggested, setSuggested] = useState<readonly string[]>([]);
  const [listOpen, setListOpen] = useState(false);
  /** The text of the newest question for emails: an answer to an older one changes nothing. */
  const asked = useRef("");
  const [role, setRole] = useState<keyof typeof GIVEN>("reader");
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
    void invite.submit(
      { email, role, q: null },
      {
        onSuccess: () => change(false),
        onError: (refused) => {
          setError(inviteErrorsParser.parse(refused).email);
          field.current?.focus();
        },
      },
    );
  };
  return (
    <>
      <Button variant="primary" size="lg" onClick={() => change(true)}>
        Invite
      </Button>
      <FormDialog
        title="Invite a person"
        action="Invite"
        pending={invite.pending}
        open={open}
        onOpenChange={change}
        field={field}
        onSubmit={submit}
      >
        <Autocomplete
          label="Email"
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
          readOnly={invite.pending}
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
          label="Role"
          className="w-full"
          items={GIVEN}
          value={role}
          disabled={invite.pending}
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
  org,
  orgName,
  person: { id, email },
  open,
  onOpenChange,
}: OrgProps & {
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
      title={`Remove ${email}?`}
      action="Remove"
      tone="destructive"
      pending={remove.pending}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={() => void remove.submit({ person: id, back: url }, { preserveScroll: true })}
    >
      They can no longer open {orgName}. What they made and wrote stays.
    </AskDialog>
  );
}

/** A person of the list, with the select of their role and the menu to take them out. Only a transfer changes the owner. */
function PersonItem({
  capabilities,
  org,
  orgName,
  person: { id, email, role, roleSet, removable },
  search: { words, shown },
  refused,
  onRefused,
}: OrgProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly orgName: string;
  readonly person: PersonRow;
  readonly search: ListSearch;
  /** Why the server refused the last role. */
  readonly refused: string | null | undefined;
  readonly onRefused: (why: string | null | undefined) => void;
}) {
  const { url } = usePage();
  const [asks, setAsks] = useState(false);
  const cancel = useAction(capabilities, "/{org}/actions/people/cancel-invitation", { org });
  const invite = useAction(capabilities, "/{org}/actions/people/invite", { org });
  const change = useAction(capabilities, "/{org}/actions/people/role", { org });
  const stay = { preserveScroll: true, preserveState: true };
  const give = (next: Role): void => {
    const q = shown === "" ? null : shown;
    onRefused(null);
    void (id == null
      ? invite.submit(
          { email, role: next, q },
          { ...stay, onError: (errors) => onRefused(inviteErrorsParser.parse(errors).email) },
        )
      : change.submit({ person: id, role: next, q }, stay));
  };
  const controls = (
    <>
      <div className="flex items-start gap-2">
        {role === "owner" ? (
          <span className="font-medium">Owner</span>
        ) : (
          <div className="min-w-0 flex-1">
            <SaveSelect
              label={`Role of ${email}`}
              width="w-28"
              items={GIVEN}
              value={role}
              pending={invite.pending || change.pending}
              onSave={give}
              error={refused}
            />
          </div>
        )}
        {(id == null || removable) && (
          <span className="ml-auto flex-none">
            <MoreMenu name={email}>
              {id == null ? (
                <DropdownMenu.Item
                  disabled={cancel.pending}
                  onClick={() => void cancel.submit({ email, back: url }, stay)}
                >
                  Cancel invitation
                </DropdownMenu.Item>
              ) : (
                <DropdownMenu.Item variant="danger" onClick={() => setAsks(true)}>
                  Remove
                </DropdownMenu.Item>
              )}
            </MoreMenu>
          </span>
        )}
      </div>
      {roleSet != null && (
        <div className="mt-1 max-w-80 text-kumo-subtle">
          <DoneByLine capabilities={capabilities} what={id == null ? "Invited" : "Set"} by={roleSet} />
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
              {id == null && <Badge variant="outline">Invited</Badge>}
            </div>
            <div className={BELOW}>{controls}</div>
          </div>
        </div>
        {id != null && (
          <RemoveDialog
            capabilities={capabilities}
            org={org}
            orgName={orgName}
            person={{ id, email }}
            open={asks}
            onOpenChange={setAsks}
          />
        )}
      </Table.Cell>
      <Table.Cell className={BESIDE}>{controls}</Table.Cell>
    </Table.Row>
  );
}

export function MembersTable({
  capabilities,
  org,
  orgName,
  people,
  search,
}: OrgProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly orgName: string;
  readonly people: readonly PersonRow[];
  readonly search: ListSearch;
}) {
  // It is here and not in the row: a person who joined after the invitation gets a new row, with the id of the member.
  const [refused, setRefused] = useState<{ email: string; why: string } | null | undefined>(null);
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
            <Table.Head>Email</Table.Head>
            <Table.Head>Role</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {people.map((person) => (
            <PersonItem
              key={person.id ?? person.email}
              capabilities={capabilities}
              org={org}
              orgName={orgName}
              person={person}
              search={search}
              refused={refused?.email === person.email ? refused.why : null}
              onRefused={(why) => setRefused(why == null ? null : { email: person.email, why })}
            />
          ))}
        </Table.Body>
      </Table>
    </LayerCard>
  );
}
