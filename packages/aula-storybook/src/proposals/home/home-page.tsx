// The home page: its title with the one button New project, then a panel for each project. With no
// project, it says what a project is, and the button is below that sentence.
import { Button } from "@cloudflare/kumo";

import { AppPage } from "./app-page.tsx";
import type { ProjectData } from "./data.ts";
import { PageHeader } from "./page-header.tsx";
import { ProjectPanel } from "./project-panel.tsx";

export function HomePage({
  projects,
  onNewProject,
  onOpen,
}: {
  readonly projects: readonly ProjectData[];
  readonly onNewProject?: (() => void) | null | undefined;
  readonly onOpen?: ((project: ProjectData) => void) | null | undefined;
}) {
  const button = (
    <Button variant="primary" size="lg" onClick={() => onNewProject?.()}>
      New project
    </Button>
  );
  if (projects.length === 0) {
    return (
      <AppPage>
        <PageHeader title="Projects" />
        <div className="flex flex-col items-start gap-6">
          <p className="m-0 text-[17px] leading-6">A project keeps related videos together in playlists.</p>
          {button}
        </div>
      </AppPage>
    );
  }
  return (
    <AppPage>
      <PageHeader title="Projects">{button}</PageHeader>
      {projects.map((project) => (
        <ProjectPanel key={project.id} {...project} onOpen={() => onOpen?.(project)} />
      ))}
    </AppPage>
  );
}
