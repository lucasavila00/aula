// The list of the tab Admins of the installation, with the form that adds one.
import type { Capabilities } from "@beff/diy";
import { Button, Input, LayerCard, Table, Text } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { emailErrorsParser, type InstallationAdminRow, type InstallationAdminsProps } from "./generated/contract.ts";

function AddAdmin({ capabilities }: { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const add = useAction(capabilities, "/-/actions/admins/add", {});
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null | undefined>(null);
  const field = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (add.pending || email.trim() === "") return;
    void add.submit(
      { email },
      {
        preserveScroll: true,
        onSuccess: () => setEmail(""),
        onError: (refused) => {
          setError(emailErrorsParser.parse(refused).email);
          field.current?.focus();
        },
      },
    );
  };
  return (
    <form noValidate onSubmit={submit} className="flex items-start gap-3">
      <div className="w-80 min-w-0 upto640:flex-1">
        <Input
          ref={field}
          type="email"
          aria-label="Email of the new admin"
          placeholder="Email"
          autoComplete="off"
          className="w-full"
          value={email}
          readOnly={add.pending}
          onChange={(event) => {
            setEmail(event.target.value);
            setError(null);
          }}
          {...(error == null ? {} : { error })}
        />
      </div>
      <Button type="submit" variant="primary" disabled={email.trim() === ""} loading={add.pending}>
        Add admin
      </Button>
    </form>
  );
}

/** An admin, with the button that removes them. Nobody removes the one that the config of the server names. */
function AdminItem({
  capabilities,
  admin: { id, email, forced },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly admin: InstallationAdminRow;
}) {
  const remove = useAction(capabilities, "/-/actions/admins/remove", {});
  return (
    <Table.Row>
      <Table.Cell className="wrap-anywhere">{email}</Table.Cell>
      <Table.Cell className="text-right">
        {forced ? (
          <Text variant="secondary" as="span">
            Set by the server
          </Text>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className="ml-auto"
            aria-label={`Remove ${email}`}
            loading={remove.pending}
            onClick={() => void remove.submit({ person: id }, { preserveScroll: true })}
          >
            Remove
          </Button>
        )}
      </Table.Cell>
    </Table.Row>
  );
}

export function InstallationAdminsList({
  capabilities,
  admins,
}: Pick<InstallationAdminsProps, "admins"> & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  return (
    <div className="flex max-w-[720px] flex-col gap-4">
      <AddAdmin capabilities={capabilities} />
      <LayerCard>
        <Table layout="fixed">
          <colgroup>
            <col />
            <col className="w-40" />
          </colgroup>
          <Table.Header>
            <Table.Row>
              <Table.Head>Email</Table.Head>
              <Table.Head>
                <span className="sr-only">Remove</span>
              </Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {admins.map((admin) => (
              <AdminItem key={admin.id} capabilities={capabilities} admin={admin} />
            ))}
          </Table.Body>
        </Table>
      </LayerCard>
    </div>
  );
}
