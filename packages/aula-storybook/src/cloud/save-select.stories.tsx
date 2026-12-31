// A select that saves at once: at rest, and while it saves.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { screen, userEvent, within } from "storybook/test";

import { SaveSelect } from "aula-cloud-client/save-select";

const ROLES = { reader: "Reader", writer: "Writer", admin: "Admin" } as const;

/** The role of a person who is a writer. The server never answers. */
function RoleOfBen() {
  const [pending, setPending] = useState(false);
  return (
    <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
      <div className="max-w-80">
        <SaveSelect
          label="Role of ben@acme.test"
          items={ROLES}
          value="writer"
          pending={pending}
          onSave={() => setPending(true)}
        />
      </div>
    </div>
  );
}

const meta = {
  title: "Cloud/Save select",
  component: RoleOfBen,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof RoleOfBen>;

export default meta;

type Story = StoryObj<typeof meta>;

export const AtRest: Story = {};
export const Saving: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Admin" }));
  },
};
