// Every name of the icon list of aula-ui (#2285), at the one size of the module.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ICON_NAMES, Icon } from "../../../aula-ui/src/icon.tsx";

const meta = {
  title: "UI/Icon",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const EveryName: Story = {
  render: () => (
    <ul className="m-0 grid list-none grid-cols-4 gap-4 p-0 text-page-fg">
      {ICON_NAMES.map((name) => (
        <li key={name} className="flex items-center gap-2 text-[14px]">
          <Icon name={name} />
          <span>{name}</span>
        </li>
      ))}
    </ul>
  ),
};
