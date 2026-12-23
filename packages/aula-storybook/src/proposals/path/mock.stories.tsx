// The mock of #2653, not connected to the app: each page says what it is, and has one link to the
// level above it. "Flow" starts at the list of the projects. Each other story is one page, and its
// links work too. "Link from a chat" is what a person sees first who opens the link of an agent.
import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  bicycle,
  diffsOf,
  draftHref,
  draftsHref,
  explainers,
  historyHref,
  longNames,
  projectHref,
  versionHref,
} from "./data.ts";
import { Flow as Mock } from "./flow.tsx";

const meta = {
  title: "Proposals/aula-cloud way up",
  component: Mock,
  args: { start: "/", draft: "published" },
  globals: { viewport: { value: "desktop" } },
} satisfies Meta<typeof Mock>;

export default meta;

type Story = StoryObj<typeof meta>;

const BICYCLE = "bicycle";
const EXPLAINERS = explainers.row.repository;
const LONG = longNames.row.repository;
const DRAFT = "ana-bicycle-1219";
const [draftVideo, publishedVideo] = bicycle.published.videos;
const [draftDiff, versionDiff] = diffsOf(bicycle.published);
/** The pages of the one video that the draft and the version of the many-videos project change. */
const changed = diffsOf(explainers).filter(({ video }) => video.state === "changed");

export const Flow: Story = { args: { draft: "open" } };
export const LinkFromAChat: Story = { args: { start: draftVideo?.href ?? "", draft: "open" } };
export const Projects: Story = {};
export const Project: Story = { args: { start: projectHref(BICYCLE) } };
export const ProjectDrafts: Story = { args: { start: draftsHref(BICYCLE) } };
export const ProjectHistory: Story = { args: { start: historyHref(BICYCLE) } };
export const Draft: Story = { args: { start: draftHref(BICYCLE, DRAFT), draft: "open" } };
export const DraftPublished: Story = { args: { start: draftHref(BICYCLE, DRAFT) } };
export const Version: Story = { args: { start: versionHref(BICYCLE, 1) } };
export const VideoOfAPublishedDraft: Story = { args: { start: draftVideo?.href ?? "" } };
export const PublishedVideo: Story = { args: { start: publishedVideo?.href ?? "" } };

export const DraftClosed: Story = { args: { start: draftHref(BICYCLE, DRAFT), draft: "closed" } };
export const VideoOfAClosedDraft: Story = { args: { start: draftVideo?.href ?? "", draft: "closed" } };
export const ChangesOfADraft: Story = { args: { start: draftDiff?.href ?? "", draft: "open" } };
export const ChangesOfAVersion: Story = { args: { start: versionDiff?.href ?? "" } };

export const ManyProject: Story = { args: { start: projectHref(EXPLAINERS) } };
export const ManyDrafts: Story = { args: { start: draftsHref(EXPLAINERS) } };
export const ManyHistory: Story = { args: { start: historyHref(EXPLAINERS) } };
export const ManyDraft: Story = { args: { start: draftHref(EXPLAINERS, explainers.drafts[0]?.branch ?? "") } };
export const ManyVersion: Story = { args: { start: versionHref(EXPLAINERS, 3) } };
export const ManyVideoOfADraft: Story = { args: { start: explainers.videos[0]?.href ?? "" } };
export const ManyPublishedVideo: Story = { args: { start: explainers.videos[1]?.href ?? "" } };

export const ManyChangesOfADraft: Story = { args: { start: changed[0]?.href ?? "" } };
export const ManyChangesOfAVersion: Story = { args: { start: changed[1]?.href ?? "" } };
export const CodeMode: Story = {
  args: { start: draftHref(EXPLAINERS, explainers.drafts[0]?.branch ?? ""), codeMode: true },
};

export const LongProject: Story = { args: { start: projectHref(LONG) } };
export const LongDraft: Story = { args: { start: draftHref(LONG, longNames.drafts[0]?.branch ?? "") } };
export const LongVideoOfADraft: Story = { args: { start: longNames.videos[0]?.href ?? "" } };
export const LongChangesOfADraft: Story = { args: { start: diffsOf(longNames)[0]?.href ?? "" } };
