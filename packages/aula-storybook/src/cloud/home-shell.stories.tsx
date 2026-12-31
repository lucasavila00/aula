// The frame of each page of an organization. On a phone, its buttons are below the title. Look at each at 1280 px and at 390 px.
import { Button } from "@cloudflare/kumo";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { HomeShell } from "aula-cloud-client/home-shell";
import { people } from "../happy-path/people.ts";
import { PageStory, storyCapabilities } from "./inertia.tsx";

const meta = { title: "Cloud/Home shell", parameters: { layout: "fullscreen" } } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const { bar, head, org, orgName, openItems } = people;
const PAGE = { bar, head, org, orgName, openItems };

/** A page with `buttons` buttons, whose content is one line. */
const shell = (buttons: readonly string[]): Story => ({
  render: () => (
    <PageStory
      component={() => (
        <HomeShell
          capabilities={storyCapabilities}
          page={PAGE}
          tab="projects"
          title="Projects"
          actions={
            buttons.length > 0 && (
              <div className="flex items-center gap-2">
                {buttons.map((name) => (
                  <Button key={name} size="lg">
                    {name}
                  </Button>
                ))}
              </div>
            )
          }
        >
          <p>The content of the page.</p>
        </HomeShell>
      )}
      name="Videos"
      props={PAGE}
    />
  ),
});

export const NoButton: Story = shell([]);
export const OneButton: Story = shell(["Add person"]);
export const TwoButtons: Story = shell(["Connect your agent", "New project"]);
