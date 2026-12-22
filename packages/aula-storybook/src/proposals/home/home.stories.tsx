// The mock of a new home page of aula-cloud (#2484), not connected to the app: the page, its
// projects and their playlists as three levels. The data is made up (data.ts).
import type { Meta, StoryObj } from "@storybook/react-vite";

import { PROJECTS } from "./data.ts";
import { HomePage } from "./home-page.tsx";

const meta = {
  title: "Proposals/aula-cloud home",
  component: HomePage,
  args: { projects: PROJECTS },
} satisfies Meta<typeof HomePage>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop: Story = { globals: { viewport: { value: "desktop" } } };
export const Phone: Story = { globals: { viewport: { value: "phone" } } };
