// The two dialogs of the web app that do something: a form, with the error of the server at its field, and a question. Look at
// each at 1280 px and at 390 px.
import { Input } from "@cloudflare/kumo";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";

import { AskDialog } from "aula-cloud-client/ask-dialog";
import { FormDialog } from "aula-cloud-client/form-dialog";
import { STRINGS } from "./fixtures.ts";

const LONG_NAME = "international-division-onboarding-and-compliance-training-videos-for-new-employees";
const none = (): void => {};

/** A form with one field. */
function Form({ pending, error }: { readonly pending: boolean; readonly error: string | null | undefined }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <FormDialog
      strings={STRINGS}
      title="Rename Two bonds"
      action="Rename"
      pending={pending}
      open
      onOpenChange={none}
      field={field}
      onSubmit={none}
    >
      <Input
        ref={field}
        label="Name"
        defaultValue={error == null ? "Two bonds" : ""}
        readOnly={pending}
        className="w-full"
        {...(error == null ? {} : { error })}
      />
    </FormDialog>
  );
}

const meta = {
  title: "Cloud/Dialogs",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const FormAtRest: Story = { render: () => <Form pending={false} error={null} /> };
export const FormSending: Story = { render: () => <Form pending error={null} /> };
export const FormRefused: Story = { render: () => <Form pending={false} error="Type a name." /> };

const ask = (name: string, tone: "primary" | "destructive", pending: boolean): Story => ({
  render: () => (
    <AskDialog
      strings={STRINGS}
      title={`Leave ${name}?`}
      action="Leave"
      tone={tone}
      pending={pending}
      open
      onOpenChange={none}
      onConfirm={none}
    >
      Only an organization admin can bring you back.
    </AskDialog>
  ),
});
export const Asks: Story = ask("Acme", "destructive", false);
export const AsksPrimary: Story = ask("Acme", "primary", false);
export const AsksPending: Story = ask("Acme", "destructive", true);
export const AsksLongName: Story = ask(LONG_NAME, "destructive", false);
