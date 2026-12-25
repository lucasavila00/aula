// The Error page of the aula-cloud web app: an error answer of the server to an Inertia visit,
// in the shell with the top bar, the HTTP status, the message, and the links to go on. An error that nobody expected has
// the same page.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Error } from "../../../aula-cloud-client/src/pages.tsx";

import { errorConflict, errorNoPerson, errorNotFound, errorUnexpected } from "./fixtures.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = {
  title: "Cloud/Error",
  component: Error,
  parameters: { layout: "fullscreen" },
  args: { capabilities: storyCapabilities },
  render: (args) => <PageStory component={Error} name="Error" props={args} />,
} satisfies Meta<typeof Error>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotFound: Story = { args: errorNotFound };
export const Conflict: Story = { args: errorConflict };
export const Unexpected: Story = { args: errorUnexpected };
export const NoPerson: Story = { args: errorNoPerson };
