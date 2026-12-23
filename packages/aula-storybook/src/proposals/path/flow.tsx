// The mock to click through: each link of a page opens the page of its address, and Publish makes
// the first version of the bicycle project. A link to a page that the mock does not have does nothing.
import { Capabilities } from "@beff/diy";
import { useState } from "react";

import type { CloudInertiaCapability, CloudShellCapability } from "../../../../aula-cloud-client/src/capabilities.ts";
import { PageStory, storyCapabilities } from "../../cloud/inertia.tsx";
import {
  bicycle,
  draftHref,
  draftsHref,
  explainers,
  historyHref,
  longNames,
  type MockProject,
  projectHref,
  versionHref,
} from "./data.ts";
import { DraftPage, HomePage, ProjectPage, VersionPage, VideoPage } from "./pages.tsx";

type Bag = { readonly capabilities: Capabilities<CloudInertiaCapability> };

/** The page at `href`, or null when the mock does not have it. */
function pageAt({ capabilities }: Bag, href: string, projects: readonly MockProject[]) {
  if (href === "/") return <HomePage capabilities={capabilities} projects={projects.map(({ row }) => row)} />;
  for (const project of projects) {
    const { repository } = project.row;
    const at = { capabilities, project };
    if (href === projectHref(repository)) return <ProjectPage {...at} tab="videos" />;
    if (href === draftsHref(repository)) return <ProjectPage {...at} tab="drafts" />;
    if (href === historyHref(repository)) return <ProjectPage {...at} tab="history" />;
    const draft = project.drafts.find(({ branch }) => href === draftHref(repository, branch));
    if (draft != null) return <DraftPage key={href} {...at} draft={draft} />;
    const version = project.versions.find((one) => href === versionHref(repository, one.version.number));
    if (version != null) return <VersionPage key={href} {...at} version={version} />;
    const video = project.videos.find((one) => one.href === href);
    if (video != null) return <VideoPage {...at} video={video} />;
  }
  return null;
}

interface FlowProps {
  /** The address of the first page. */
  readonly start: string;
  /** Whether the bicycle project has its first version. */
  readonly published: boolean;
  /** The bag that `PageStory` gives to a page. The mock makes its own: its links work. */
  readonly capabilities?: Capabilities<CloudShellCapability> | null | undefined;
}

function Pages({ start, published: startPublished }: FlowProps) {
  const [href, setHref] = useState(start);
  const [published, setPublished] = useState(startPublished);
  const projects = [published ? bicycle.published : bicycle.draft, explainers, longNames];
  const { inertia } = storyCapabilities;
  const capabilities = Capabilities.create<CloudInertiaCapability>({
    inertia: {
      href: (link) => inertia.href(link),
      visit: (link) => {
        const next = inertia.href(link);
        if (pageAt({ capabilities: storyCapabilities }, next, projects) == null) return;
        setHref(next);
        window.scrollTo(0, 0);
      },
      post: async (path) => {
        if (path === "/actions/draft/publish") setPublished(true);
      },
    },
  });
  return pageAt({ capabilities }, href, projects);
}

export function Flow({ start, published }: FlowProps) {
  return <PageStory<FlowProps> component={Pages} name="Mock" props={{ start, published }} />;
}
