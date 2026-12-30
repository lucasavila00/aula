// A select that saves at once: at rest, while it saves, and after a refusal.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { screen, userEvent, within } from "storybook/test";

import { SaveSelect } from "aula-cloud-client/save-select";

const ROLES = { reader: "Reader", writer: "Writer", admin: "Admin" } as const;

/** The role of a person who is a writer. The server never answers, or it refuses at once with `refusal`. */
function RoleOfBen({ refusal }: { readonly refusal: string | null | undefined }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null | undefined>(null);
  return (
    <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
      <div className="max-w-80">
        <SaveSelect
          label="Role of ben@acme.test"
          items={ROLES}
          value="writer"
          pending={pending}
          onSave={() => {
            setPending(refusal == null);
            setError(refusal);
          }}
          error={error}
        />
      </div>
    </div>
  );
}

const meta = {
  title: "Cloud/Save select",
  component: RoleOfBen,
  parameters: { layout: "fullscreen" },
  args: { refusal: null },
} satisfies Meta<typeof RoleOfBen>;

export default meta;

type Story = StoryObj<typeof meta>;

const chooseAdmin: NonNullable<Story["play"]> = async ({ canvasElement }) => {
  await userEvent.click(within(canvasElement).getByRole("combobox"));
  await userEvent.click(await screen.findByRole("option", { name: "Admin" }));
};
export const AtRest: Story = {};
export const Saving: Story = { play: chooseAdmin };
export const Refused: Story = {
  args: { refusal: "ben@acme.test is a member. Change the role in the list." },
  play: chooseAdmin,
};
