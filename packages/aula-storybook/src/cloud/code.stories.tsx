// The Code page of the aula-cloud web app: the Kumo Artifacts file tree and file view, with the
// fixture repository, and a reader or a writer.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { Code } from "../../../aula-cloud-client/src/pages.tsx";

import {
  storyArtifacts,
  codeEmptyReader,
  codeEmptyWriter,
  codeFileWriter,
  codeLongNames,
  codeTreeReader,
  codeTreeWriter,
} from "./fixtures.ts";
import { PageStory } from "./inertia.tsx";

const meta = {
  title: "Cloud/Code",
  component: Code,
  parameters: { layout: "fullscreen" },
  render: (args) => <PageStory component={Code} name="Code" props={args} artifacts={storyArtifacts} />,
} satisfies Meta<typeof Code>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: codeEmptyWriter };
export const EmptyReader: Story = { args: codeEmptyReader };
export const Typical: Story = { args: codeTreeWriter };
export const File: Story = { args: codeFileWriter };
export const Reader: Story = { args: codeTreeReader };
export const Writer: Story = { args: codeTreeWriter };
export const LongNames: Story = { args: codeLongNames };
