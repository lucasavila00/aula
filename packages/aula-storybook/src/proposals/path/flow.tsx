// The mock to click through: each link of a page opens the page of its address, and Publish
// and Close change the draft of the bicycle project. A link to a page that the mock does not have does nothing.
import { Capabilities } from "@beff/diy";
import type { DraftState } from "aula-cloud-core";
import { useState } from "react";

import type { CloudAppCapability, CloudShellCapability } from "../../../../aula-cloud-client/src/capabilities.ts";
import { PageStory, storyCapabilities } from "../../cloud/inertia.tsx";
import { http } from "../../happy-path/data.ts";
import {
  bicycle,
  diffsOf,
  draftHref,
  draftsHref,
  explainers,
  historyHref,
  longNames,
  type MockProject,
  projectHref,
  versionHref,
} from "./data.ts";
import { CodeDraftPage, DiffPage, DraftPage, HomePage, ProjectPage, VersionPage, VideoPage } from "./pages.tsx";

/** The page at `href`, or null when the mock does not have it. */
function pageAt(
  { capabilities }: { readonly capabilities: Capabilities<CloudAppCapability> },
  href: string,
  projects: readonly MockProject[],
  codeMode: boolean,
) {
  if (href === "/") return <HomePage capabilities={capabilities} projects={projects.map(({ row }) => row)} />;
  for (const project of projects) {
    const { repository } = project.row;
    if (href === projectHref(repository))
      return <ProjectPage capabilities={capabilities} project={project} tab="videos" />;
    if (href === draftsHref(repository))
      return <ProjectPage capabilities={capabilities} project={project} tab="drafts" />;
    if (href === historyHref(repository))
      return <ProjectPage capabilities={capabilities} project={project} tab="history" />;
    const draft = project.drafts.find(({ branch }) => href === draftHref(repository, branch));
    if (draft != null && codeMode)
      return <CodeDraftPage key={href} capabilities={capabilities} project={project} draft={draft} />;
    if (draft != null) return <DraftPage key={href} capabilities={capabilities} project={project} draft={draft} />;
    const version = project.versions.find((one) => href === versionHref(repository, one.version.number));
    if (version != null)
      return <VersionPage key={href} capabilities={capabilities} project={project} version={version} />;
    const diff = diffsOf(project).find((one) => one.href === href);
    if (diff != null) return <DiffPage capabilities={capabilities} project={project} diff={diff} />;
    const video = project.videos.find((one) => one.href === href);
    if (video != null) return <VideoPage capabilities={capabilities} project={project} video={video} />;
  }
  return null;
}

interface FlowProps {
  /** The address of the first page. */
  readonly start: string;
  /** The state of the draft of the bicycle project. */
  readonly draft: DraftState;
  readonly codeMode?: boolean | null | undefined;
  /** The bag that `PageStory` gives to a page. The mock makes its own: its links work. */
  readonly capabilities?: Capabilities<CloudShellCapability> | null | undefined;
}

function Pages({ start, draft: startDraft, codeMode }: FlowProps) {
  const [href, setHref] = useState(start);
  const [draft, setDraft] = useState(startDraft);
  const projects = [bicycle[draft], explainers, longNames];
  const { inertia } = storyCapabilities;
  const capabilities = Capabilities.create<CloudAppCapability>({
    http,
    clipboard: storyCapabilities.clipboard,
    inertia: {
      href: (link) => inertia.href(link),
      visit: (link) => {
        const next = inertia.href(link);
        if (pageAt({ capabilities: storyCapabilities }, next, projects, false) == null) return;
        setHref(next);
        window.scrollTo(0, 0);
      },
      post: async (path) => {
        if (path === "/actions/draft/publish") setDraft("published");
        if (path === "/actions/draft/close") setDraft("closed");
      },
    },
  });
  return pageAt({ capabilities }, href, projects, codeMode === true);
}

export function Flow({ start, draft, codeMode }: FlowProps) {
  return <PageStory<FlowProps> component={Pages} name="Mock" props={{ start, draft, codeMode }} />;
}
