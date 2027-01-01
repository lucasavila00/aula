// The fields of the dialogs of name-dialog.tsx and of the card of name-form.tsx: the name and the address of a project or of an
// organization.
import { Input, Text } from "@cloudflare/kumo";
import type { Ref } from "react";

import type { AddressRefusal, NameRefusal } from "./generated/contract.ts";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The start of the address of an organization in the app with the URL `app`, as the app shows it: with no `https://`. */
export const orgStart = (app: string): string => `${app.replace(/^https?:\/\//, "")}/`;

/** The start of the address of a project of the organization with the URL `org`. */
export const projectStart = (org: string): string => `${orgStart(org)}projects/`;

/** The address while a person types it: lowercase letters and digits with no accent, `_`, and `-` for each
 * other text. The server has the rule of an address. */
export const typedAddress = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^[-_]+/, "")
    .slice(0, 63);

type FieldProps<Refusal> = {
  readonly strings: CloudStrings;
  readonly ref?: Ref<HTMLInputElement> | null | undefined;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Why the server refused the value. */
  readonly error: Refusal | null | undefined;
  readonly readOnly: boolean;
};

/** What the server says of a wrong address. */
function textOfRefusal({ refusals }: CloudStrings, of: "project" | "org", refused: AddressRefusal): string {
  switch (refused.code) {
    case "wrong":
      return fill(refusals.addressWrong, { rule: refusals.addressRule });
    case "capitals":
      return fill(refusals.addressCapitals, { lower: refused.lower, rule: refusals.addressRule });
    case "ofApp":
      return fill(refusals.addressOfApp, { address: refused.address });
    case "taken":
      return of === "org" ? refusals.orgHasAddress : refusals.projectHasAddress;
    case "takenByArchived":
      return refusals.archivedHasAddress;
  }
}

export function NameField({ strings, onChange, error, ...field }: FieldProps<NameRefusal>) {
  return (
    <Input
      {...field}
      name="name"
      label={strings.names.name}
      onChange={(event) => onChange(event.target.value)}
      autoComplete="off"
      className="w-full"
      {...(error == null ? {} : { error: strings.refusals.noName })}
    />
  );
}

/** The address, with the whole link below it, and `note` below the link. */
export function AddressField({
  strings,
  of,
  start,
  note,
  onChange,
  error,
  ...field
}: FieldProps<AddressRefusal> & {
  /** What has the address. */
  readonly of: "project" | "org";
  /** What is before the address in the link. */
  readonly start: string;
  readonly note?: string | null | undefined;
}) {
  const link = (
    <span className="wrap-anywhere">
      {start}
      <b className="font-semibold text-kumo-default">{field.value}</b>
      {note != null && (
        <>
          <br />
          {note}
        </>
      )}
    </span>
  );
  return (
    <div className="flex flex-col gap-1">
      <Input
        {...field}
        name="address"
        label={strings.names.address}
        description={link}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className="w-full"
        {...(error == null ? {} : { error: textOfRefusal(strings, of, error) })}
      />
      {/* Kumo shows the error in the place of the description. */}
      {error != null && (
        <Text variant="secondary" size="sm">
          {link}
        </Text>
      )}
    </div>
  );
}
