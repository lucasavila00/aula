// The mock of the new project flow of aula-cloud (#2484), not connected to the app. The story Flow
// is the whole flow to click through, with local state only. Each other story is one screen of it.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { userEvent, within } from "storybook/test";

import { PROJECTS, type ProjectData } from "./data.ts";
import { HomePage } from "./home-page.tsx";
import { type NewProject, NewProjectDialog } from "./new-project-dialog.tsx";
import { NewProjectPage } from "./new-project-page.tsx";

const NAME = "Customer training";

/** Puts nothing on the clipboard: the page of a story has no permission for it. */
const copy = async (): Promise<void> => {};

/** The flow with local state: `wait` stands for the time that the app takes to create a project. */
function Flow({ start, wait }: { readonly start: readonly ProjectData[]; readonly wait: () => Promise<void> }) {
  const [projects, setProjects] = useState(start);
  const [page, setPage] = useState<ProjectData | null | undefined>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [taken, setTaken] = useState<string | null | undefined>(null);
  const create = async ({ id, name }: NewProject): Promise<void> => {
    setPending(true);
    await wait();
    setPending(false);
    if (projects.some((project) => project.id === id)) {
      setTaken(id);
      return;
    }
    const project: ProjectData = { id, name, playlists: [] };
    setProjects([project, ...projects]);
    setOpen(false);
    setPage(project);
  };
  if (page != null) return <NewProjectPage name={page.name} onHome={() => setPage(null)} onCopy={copy} />;
  return (
    <>
      <HomePage
        projects={projects}
        onNewProject={() => {
          setTaken(null);
          setOpen(true);
        }}
        onOpen={(project) => {
          if (project.playlists.length === 0) setPage(project);
        }}
      />
      <NewProjectDialog
        open={open}
        pending={pending}
        taken={taken}
        onOpenChange={setOpen}
        onCreate={(project) => void create(project)}
      />
    </>
  );
}

const soon = (): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, 900);
  });
const atOnce = async (): Promise<void> => {};
const never = (): Promise<void> => new Promise(() => undefined);

const meta = {
  title: "Proposals/aula-cloud new project",
  component: Flow,
  args: { start: [], wait: atOnce },
  globals: { viewport: { value: "desktop" } },
} satisfies Meta<typeof Flow>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Opens the dialog, types `name`, and does `then` in the dialog. */
const inDialog =
  (name: string, ...then: readonly ("Edit the address" | "Create project")[]): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "New project" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    if (name !== "") await userEvent.type(dialog.getByRole("textbox", { name: "Name" }), name);
    for (const button of then) await userEvent.click(dialog.getByRole("button", { name: button }));
  };

export const WholeFlow: Story = { name: "Flow", args: { wait: soon } };
export const NoProject: Story = { name: "1. No project" };
export const Dialog: Story = { name: "2. New project", play: inDialog(NAME) };
export const DialogOnHome: Story = {
  name: "2. New project, on the page with projects",
  args: { start: PROJECTS },
  play: inDialog(NAME),
};
export const EditAddress: Story = { name: "3. Edit the address", play: inDialog(NAME, "Edit the address") };
export const NoName: Story = { name: "4. Error: no name", play: inDialog("", "Create project") };
export const AddressTaken: Story = {
  name: "4. Error: address taken",
  args: { start: PROJECTS },
  play: inDialog("Product launch", "Create project"),
};
export const Creating: Story = {
  name: "5. Creating",
  args: { wait: never },
  play: inDialog(NAME, "Create project"),
};
export const ProjectPage: Story = {
  name: "6. The new project",
  render: () => <NewProjectPage name={NAME} onCopy={copy} />,
};
export const HomeAfter: Story = {
  name: "7. Back on the home page",
  args: { start: [{ id: "customer-training", name: NAME, playlists: [] }] },
};
