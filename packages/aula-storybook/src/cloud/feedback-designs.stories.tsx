// Two designs of the row of a comment and of an issue, with the same content.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Beside } from "./feedback-designs/beside.tsx";
import { Timeline } from "./feedback-designs/timeline.tsx";
import { WIDE } from "./more-menu.ts";

const meta = {
  title: "Cloud/Feedback designs",
  parameters: { layout: "fullscreen" },
  globals: WIDE,
  decorators: [
    (Story) => (
      <div className="flex min-h-dvh max-w-[928px] flex-col gap-8 bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default upto640:p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const DesignA: Story = { render: () => <Timeline /> };
export const DesignB: Story = { render: () => <Beside /> };
