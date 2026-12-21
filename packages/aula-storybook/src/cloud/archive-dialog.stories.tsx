// The confirmation dialog of Archive, the vendored Kumo Artifacts dialog with the text of aula-cloud.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { DeleteDialog } from "../../../aula-cloud-client/src/kumo/artifacts/artifacts-actions.tsx";

const meta = {
  title: "Cloud/Archive dialog",
  component: DeleteDialog,
  parameters: { layout: "centered" },
  args: {
    repo: "Demo videos",
    open: true,
    onOpenChange: () => {},
    onDelete: async () => {},
  },
} satisfies Meta<typeof DeleteDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Confirmation: Story = {};
