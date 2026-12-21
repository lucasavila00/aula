// The mock of a new home page of aula-cloud (#2484), not connected to the app: the page, its
// projects and their playlists as three levels. The data is made up (data.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";
import { TopBar, type TopBarData } from "aula-ui";

import { PROJECTS, type ProjectData } from "./data.ts";
import { PageHeader } from "./page-header.tsx";
import { ProjectPanel } from "./project-panel.tsx";

const BAR: TopBarData = {
  home: "#",
  path: [{ kind: "projects", name: "Projects", href: "#" }],
  projects: [],
  user: "ana@acme.test",
  email: "ana@acme.test",
  codeMode: false,
  about: { name: "aula-cloud", version: "0.0.0", commit: null },
  signIn: null,
};

const nothing = (): void => undefined;

function HomePage({ projects }: { readonly projects: readonly ProjectData[] }) {
  return (
    <div className="min-h-dvh bg-kumo-tint font-app text-[14px] leading-5 text-kumo-default">
      <TopBar data={BAR} onNavigate={nothing} onCopy={() => Promise.resolve()} />
      <main className="mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5">
        <PageHeader title="Projects" action="New project" onAction={nothing} />
        {projects.map((project) => (
          <ProjectPanel key={project.id} {...project} />
        ))}
      </main>
    </div>
  );
}

const meta = {
  title: "Proposals/aula-cloud home",
  component: HomePage,
  args: { projects: PROJECTS },
} satisfies Meta<typeof HomePage>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop: Story = { globals: { viewport: { value: "desktop" } } };
export const Phone: Story = { globals: { viewport: { value: "phone" } } };
