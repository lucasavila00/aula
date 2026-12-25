// The fields of the dialog New project and of the tab Settings: the name and the address of a project.
import { Input, Text } from "@cloudflare/kumo";
import type { Ref } from "react";

import { cloudApp } from "./app.ts";

/** The start of the address of a project, as the app shows it: with no `https://`. */
export const addressStart = (app: string): string =>
  `${new URL(app).host}${cloudApp.href({ to: "/projects/{address}", params: { address: "" } })}`;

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

type FieldProps = {
  readonly ref?: Ref<HTMLInputElement> | null | undefined;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Why the server refused the value. */
  readonly error: string | null | undefined;
  readonly readOnly: boolean;
};

export function NameField({ onChange, error, ...field }: FieldProps) {
  return (
    <Input
      {...field}
      name="name"
      label="Name"
      onChange={(event) => onChange(event.target.value)}
      autoComplete="off"
      className="w-full"
      {...(error == null ? {} : { error })}
    />
  );
}

/** The address, with the whole link below it, and `note` below the link. */
export function AddressField({
  app,
  note,
  onChange,
  error,
  ...field
}: FieldProps & {
  /** The origin of the app. */
  readonly app: string;
  readonly note?: string | null | undefined;
}) {
  const link = (
    <span className="wrap-anywhere">
      {addressStart(app)}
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
        label="Address"
        description={link}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className="w-full"
        {...(error == null ? {} : { error })}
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
