// The pages of today with the data of the mock (#2653), to compare: the app's own pages.
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Check, TopBarData } from "aula-cloud-core";

import {
  Branch,
  Branches,
  History,
  Repository,
  Version,
  Video,
  VideoDiff,
} from "../../../../aula-cloud-client/src/pages.tsx";
import { PageStory, storyCapabilities } from "../../cloud/inertia.tsx";
import * as happy from "../../happy-path/data.ts";
import {
  bankToday,
  bicycle,
  diffsOf,
  draftHref,
  explainers,
  longNames,
  type MockProject,
  type MockVideo,
  projectHref,
  versionHref,
} from "./data.ts";

const meta = {
  title: "Proposals/aula-cloud way up/Today",
  globals: { viewport: { value: "desktop" } },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const OTHERS = [bicycle.published, explainers, longNames];
const PASSED: Check = { state: "passed" };
const bag = { capabilities: storyCapabilities };

/** The bar as the server makes it: the path of the page, and the other projects. */
const barOf = (
  { row: { repository, name } }: MockProject,
  video?: Pick<MockVideo, "title" | "href" | "draft"> | null | undefined,
): TopBarData => ({
  ...happy.project.bar,
  path: [
    { kind: "project", name, href: projectHref(repository) },
    ...(video?.draft == null
      ? []
      : [{ kind: "draft" as const, name: video.draft.name, href: draftHref(repository, video.draft.branch) }]),
    ...(video == null ? [] : [{ kind: "video" as const, name: video.title, href: video.href }]),
  ],
  projects: OTHERS.filter(({ row }) => row.repository !== repository).map(({ row }) => ({
    name: row.name,
    href: projectHref(row.repository),
  })),
});

const projectOf = (project: MockProject) => (
  <PageStory
    component={Repository}
    name="Repository"
    props={{
      bar: barOf(project),
      ...project.row,
      repositoryName: project.row.name,
      connector: "https://videos.example.com/mcp",
      hasDraft: true,
      ...bag,
    }}
  />
);
const draftsOf = (project: MockProject) => (
  <PageStory
    component={Branches}
    name="Branches"
    props={{ bar: barOf(project), repository: project.row.repository, branches: project.draftRows, ...bag }}
  />
);
const historyOf = (project: MockProject) => (
  <PageStory
    component={History}
    name="History"
    props={{
      bar: barOf(project),
      repository: project.row.repository,
      repositoryName: project.row.name,
      versions: project.versionRows,
      ...bag,
    }}
  />
);
const draftOf = (project: MockProject) => (
  <>
    {project.drafts.map((draft) => (
      <PageStory
        key={draft.branch}
        component={Branch}
        name="Branch"
        props={{ bar: barOf(project), ...draft, ...bag }}
      />
    ))}
  </>
);
const versionOf = (project: MockProject) => (
  <>
    {project.versions.map((version) => (
      <PageStory
        key={version.version.number}
        component={Version}
        name="Version"
        props={{ bar: barOf(project), ...version, ...bag }}
      />
    ))}
  </>
);

/** The changes of the first video of each version. */
const versionDiffOf = (project: MockProject) => (
  <>
    {project.versions.map(({ version, changes }) => {
      const diff = diffsOf(project).find((one) => one.version?.version.number === version.number);
      return diff == null || changes == null ? null : (
        <PageStory
          key={version.number}
          component={VideoDiff}
          name="VideoDiff"
          props={{
            bar: barOf(project, { title: diff.video.title, href: diff.href }),
            repository: project.row.repository,
            video: diff.video,
            changes,
            check: PASSED,
            from: {
              label: "In version",
              name: String(version.number),
              href: versionHref(project.row.repository, version.number),
            },
            base: diff.from ?? "nothing",
            ...bag,
          }}
        />
      );
    })}
  </>
);

/** The page of a video: its frame has the still picture of the player. */
const videoOf = (project: MockProject, at: number) => {
  const video = project.videos[at];
  if (video == null) throw new Error("the project has no such video");
  const { phone, desktop, wide } = project === explainers ? bankToday : video.picture;
  const picture = `<body style="margin:0"><picture><source media="(max-width: 640px)" srcset="${phone}"><source media="(min-width: 1360px)" srcset="${wide}"><img style="display:block;width:100%" src="${desktop}"></picture>`;
  return (
    <PageStory
      component={Video}
      name="Video"
      props={{
        bar: barOf(project, video),
        repository: project.row.repository,
        title: video.title,
        frame: URL.createObjectURL(
          new Blob([picture.replaceAll('="/', `="${location.origin}/`)], { type: "text/html" }),
        ),
        ...bag,
      }}
    />
  );
};

export const Project: Story = { render: () => projectOf(bicycle.published) };
export const ProjectDrafts: Story = { render: () => draftsOf(bicycle.published) };
export const ProjectHistory: Story = { render: () => historyOf(bicycle.published) };
export const Draft: Story = { render: () => draftOf(bicycle.open) };
export const VersionPage: Story = { name: "Version", render: () => versionOf(bicycle.published) };
export const VideoOfADraft: Story = { render: () => videoOf(bicycle.open, 0) };
export const PublishedVideo: Story = { render: () => videoOf(bicycle.published, 1) };
export const ChangesOfAVersion: Story = { render: () => versionDiffOf(bicycle.published) };
export const ManyProject: Story = { render: () => projectOf(explainers) };
export const ManyDraft: Story = { render: () => draftOf(explainers) };
export const ManyVideoOfADraft: Story = { render: () => videoOf(explainers, 0) };
export const LongDraft: Story = { render: () => draftOf(longNames) };
export const LongVideoOfADraft: Story = { render: () => videoOf(longNames, 0) };
