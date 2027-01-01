// The home pages: that of an organization, and the two of a person with no sign-in. The page `/` of a person is in orgs.tsx.
import type { Capabilities } from "@beff/diy";
import { Button, LayerCard, LinkButton } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";
import { fill } from "aula-ui/ui-catalog";
import { useState } from "react";

import { ConnectDialog, ConnectSteps, STEPS } from "./agent-steps.tsx";
import type { CalendarCapability, CloudShellCapability } from "./capabilities.ts";
import type { ListedHomeProps, VideosProps, WelcomeProps } from "./generated/contract.ts";
import { HomeShell } from "./home-shell.tsx";
import { ListedRows } from "./listed.tsx";
import { NewProjectDialog } from "./name-dialog.tsx";
import { PageControls } from "./page-controls.tsx";
import { ProjectBox } from "./project.tsx";
import { ProjectSearch } from "./project-search.tsx";
import { FIRST_PLAYLISTS } from "./search.ts";
import { PAGE, Shell } from "./shell.tsx";
import { FOCUS } from "./top-bar.tsx";
import { cloudStrings } from "./ui-catalog/index.ts";
import { ONE_VIEW, useServerList } from "./use-list-search.ts";

/** The home page: its title with the buttons Connect your agent and New project, then the search and a
 * panel for each project. With no project, it says what a project is, with New project below that sentence, and then
 * shows the steps to connect. */
export function Videos({
  capabilities,
  app,
  connector,
  agentSetups,
  projects,
  ...page
}: VideosProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const [creating, setCreating] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const strings = cloudStrings(page.bar.language);
  const button = page.bar.rights.includes("makeProject") && (
    <Button variant="primary" size="lg" className="max-[359px]:px-3" onClick={() => setCreating(true)}>
      {strings.home.newProject}
    </Button>
  );
  const empty = projects.length === 0;
  return (
    <HomeShell
      capabilities={capabilities}
      page={page}
      tab="projects"
      title={strings.home.projects}
      actions={
        !empty && (
          // The narrowest phone has no place for the two buttons at their full width.
          <div className="flex items-center gap-2 max-[359px]:gap-1">
            <Button variant="secondary" size="lg" className="max-[359px]:px-3" onClick={() => setConnecting(true)}>
              {strings.home.connect}
            </Button>
            {button}
          </div>
        )
      }
    >
      {empty ? (
        <>
          {button !== false && <div>{button}</div>}
          <LayerCard className={STEPS}>
            <ConnectSteps
              capabilities={capabilities}
              strings={strings}
              connector={connector}
              agentSetups={agentSetups}
            />
          </LayerCard>
        </>
      ) : (
        <>
          <ProjectSearch
            capabilities={capabilities}
            strings={strings}
            codeMode={page.bar.codeMode}
            rights={page.bar.rights}
            projects={projects}
          />
          <ConnectDialog
            capabilities={capabilities}
            strings={strings}
            connector={connector}
            agentSetups={agentSetups}
            open={connecting}
            onOpenChange={setConnecting}
          />
        </>
      )}
      <NewProjectDialog
        capabilities={capabilities}
        strings={strings}
        org={page.org}
        app={app}
        open={creating}
        onOpenChange={setCreating}
      />
    </HomeShell>
  );
}

/** The home page of a person with no sign-in, when a listed project has a published video: these projects. */
export function ListedHome({
  capabilities,
  bar,
  head,
  projects,
}: ListedHomeProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { onCursor } = useServerList(capabilities, {
    name: strings.home.projects,
    views: ONE_VIEW,
    only: ["projects"],
  });
  return (
    <Shell capabilities={capabilities} bar={bar} head={{ ...head, description: strings.titles.welcome }}>
      <PageHeader title={strings.home.projects} />
      <ul className="flex flex-col gap-6 upto640:gap-4">
        {projects.items.map((project) => (
          <li key={project.address} aria-label={fill(strings.project.named, { name: project.name })}>
            <ProjectBox
              capabilities={capabilities}
              strings={strings}
              showAddress={false}
              project={project}
              more={project.playlists.length > FIRST_PLAYLISTS}
            >
              <ListedRows
                capabilities={capabilities}
                strings={strings}
                project={{ ...project, playlists: project.playlists.slice(0, FIRST_PLAYLISTS) }}
                headingLevel={3}
              />
            </ProjectBox>
          </li>
        ))}
      </ul>
      <PageControls strings={strings} page={projects} onCursor={onCursor} />
    </Shell>
  );
}

/** The home page of a person with no sign-in, when no listed project has a published video: what aula-cloud is, and
 * Sign in. */
export function Welcome({ signIn, language }: WelcomeProps) {
  const strings = cloudStrings(language).welcome;
  return (
    <main
      className={`flex min-h-dvh flex-col items-center justify-center bg-page-canvas px-6 py-10 text-center ${PAGE} ${FOCUS}`}
    >
      {/* The box of the mark has empty space above the ink: with it, the block is too low. */}
      <Icon name="aula" className="-mt-6 size-24 upto640:-mt-5 upto640:size-20" />
      <h1 className="m-0 mt-4 text-[40px] leading-12 font-bold tracking-tight upto640:text-[32px] upto640:leading-10">
        {"aula-cloud"}
      </h1>
      <p className="m-0 mt-3 max-w-[340px] text-[18px] leading-7 text-balance text-kumo-subtle">{strings.what}</p>
      <LinkButton variant="primary" size="lg" className="mt-8 h-12 px-8 text-[16px] font-semibold" href={signIn}>
        {strings.signIn}
      </LinkButton>
    </main>
  );
}
