// The tags of the pages that not each person sees, as an admin with code mode on has them: in the tabs of the home page and
// of a project, and beside the title of a page. On a phone, the row of tabs scrolls.
import type { Meta, StoryObj } from "@storybook/react-vite";

import * as pages from "../../../aula-cloud-client/src/pages.tsx";
import { home, project } from "../happy-path/data.ts";
import { narrationUrls } from "../happy-path/narration-urls.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";
import { allRuns } from "./runs.ts";

const meta = { title: "Cloud/Page tags", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const bag = { capabilities: storyCapabilities };
const PHONE = { viewport: { value: "phone375", isRotated: false } };

export const HomeTabs: Story = {
  render: () => (
    <PageStory
      component={pages.Videos}
      name="Videos"
      props={{ ...home, bar: { ...home.bar, codeMode: true }, ...bag }}
    />
  ),
};
export const HomeTabsPhone: Story = { ...HomeTabs, globals: PHONE };
export const ProjectTabs: Story = {
  render: () => (
    <PageStory
      component={pages.Project}
      name="Project"
      props={{ ...project, bar: { ...project.bar, codeMode: true }, ...bag }}
    />
  ),
};
export const ProjectTabsPhone: Story = { ...ProjectTabs, globals: PHONE };
export const AdminTitle: Story = {
  render: () => (
    <PageStory
      component={pages.NarrationUrls}
      name="NarrationUrls"
      props={{ ...narrationUrls, bar: { ...narrationUrls.bar, codeMode: true }, ...bag }}
    />
  ),
};
export const AdminTitlePhone: Story = { ...AdminTitle, globals: PHONE };
export const CodeModeTitle: Story = {
  render: () => <PageStory component={pages.Runs} name="Runs" props={{ ...allRuns, ...bag }} />,
};
