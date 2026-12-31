// The link in a text to a page: in a sentence, alone, and with a long name that goes on in the next line. Look at each at
// 1280 px and at 390 px, in light and in dark.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { PageLink } from "aula-cloud-client/page-link";
import { storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Page link",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const link = (text: string) => (
  <PageLink capabilities={storyCapabilities} to="/{org}/runs" params={{ org: "acme" }}>
    {text}
  </PageLink>
);

export const InSentence: Story = { render: () => <p className="m-0">Published as {link("version 3")} by Ana.</p> };
export const Alone: Story = { render: () => <p className="m-0">{link("Show all the downloads")}</p> };
export const LongName: Story = {
  render: () => (
    <p className="m-0 max-w-[300px] wrap-anywhere">
      from the draft {link("International division onboarding and compliance training videos for new employees")}
    </p>
  ),
};
