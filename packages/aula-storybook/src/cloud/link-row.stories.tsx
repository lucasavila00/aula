// The row of a table and the row of a list that open a page. The place of a row that a click opens is all the row, but not its
// other links, buttons and menus.
import { DropdownMenu, LayerCard, Table } from "@cloudflare/kumo";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { BranchRef } from "../../../aula-cloud-client/src/git-parts.tsx";
import { LinkRow, RowLink, RowPart } from "../../../aula-cloud-client/src/link-row.tsx";
import { MoreMenu } from "../../../aula-cloud-client/src/more-menu.tsx";

import { storyCapabilities } from "./inertia.tsx";

const PART = { capabilities: storyCapabilities, org: "acme", address: "demo-videos" };
const TITLES = ["Run 456", "Run 455", "Run 454"] as const;

const meta = {
  title: "Cloud/Link row",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const link = (title: string) => (
  <RowLink capabilities={storyCapabilities} href="/acme/projects/demo-videos/runs/456">
    {title}
  </RowLink>
);
const branch = (
  <RowPart>
    <BranchRef {...PART} branch="feature/add-docs" />
  </RowPart>
);
const menu = (title: string) => (
  <RowPart>
    <MoreMenu name={title}>
      <DropdownMenu.Item>Retry</DropdownMenu.Item>
    </MoreMenu>
  </RowPart>
);

export const TableRows: Story = {
  render: () => (
    <LayerCard>
      <Table>
        <Table.Body>
          {TITLES.map((title) => (
            <LinkRow key={title} as="tr">
              <Table.Cell>{link(title)}</Table.Cell>
              <Table.Cell>{branch}</Table.Cell>
              <Table.Cell>{menu(title)}</Table.Cell>
            </LinkRow>
          ))}
        </Table.Body>
      </Table>
    </LayerCard>
  ),
};

/** The last row opens nothing. */
export const ListRows: Story = {
  render: () => (
    <LayerCard render={<ul />}>
      {TITLES.map((title) => (
        <LinkRow key={title} as="li" className="flex items-center gap-4">
          {link(title)}
          {branch}
          {menu(title)}
        </LinkRow>
      ))}
      <LinkRow as="li">This video is deleted</LinkRow>
    </LayerCard>
  ),
};

/** The Tab key goes to the link of the first row. */
export const KeyboardFocus: Story = { ...TableRows, play: ({ userEvent }) => userEvent.tab() };
export const KeyboardFocusInList: Story = { ...ListRows, play: ({ userEvent }) => userEvent.tab() };
