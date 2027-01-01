// The tabs Drafts and Issues of the home page of the aula-cloud web app: what is open in all the projects. Look at each at
// 1280 px and at 390 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import type { OrgDraftsProps, OrgIssuesProps } from "aula-cloud-client/contract";
import { pages } from "aula-cloud-client";
import { orgDrafts, orgIssues, orgNoDraft, orgNoIssue } from "../happy-path/lists.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Home lists", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const bag = { capabilities: storyCapabilities };

const draftsOf = (props: OrgDraftsProps, q?: string | null | undefined): Story => ({
  render: () => (
    <PageStory
      component={pages.OrgDrafts}
      name="OrgDrafts"
      url={q == null ? "/" : `/?q=${q}`}
      props={{ ...props, ...bag }}
    />
  ),
});
export const Drafts = draftsOf(orgDrafts);
/** The name of a project finds its drafts. */
export const DraftsSearch = draftsOf(orgDrafts, "launch");
export const DraftsCodeMode = draftsOf({ ...orgDrafts, bar: { ...orgDrafts.bar, codeMode: true } });
export const DraftsEmpty = draftsOf(orgNoDraft);

const issuesOf = (props: OrgIssuesProps, q?: string | null | undefined): Story => ({
  render: () => (
    <PageStory
      component={pages.OrgIssues}
      name="OrgIssues"
      url={q == null ? "/" : `/?q=${q}`}
      props={{ ...props, ...bag }}
    />
  ),
});
const ofOnboarding = orgIssues.issues.items.filter(({ projectName }) => projectName === "Team onboarding");
export const Issues = issuesOf(orgIssues);
/** The server searches the issues: the page has those that match. */
export const IssuesSearch = issuesOf(
  { ...orgIssues, issues: { ...orgIssues.issues, items: ofOnboarding, total: ofOnboarding.length } },
  "onboarding",
);
export const IssuesEmpty = issuesOf(orgNoIssue);
