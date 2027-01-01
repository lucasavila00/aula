// The three forms of a time, for a person in São Paulo (3 hours before UTC). It is 22 December 2026, 14:00 there. The last row is
// a time near midnight: it is 22 December in UTC, and still 21 December for the person.
import { LayerCard, Table } from "@cloudflare/kumo";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { LocalDay, LocalHour, LocalTime } from "aula-cloud-client/local-time";

import { storyCapabilities } from "./inertia.tsx";
import { STRINGS } from "./fixtures.ts";

const TIMES = [
  { name: "Today", time: "2026-12-22T16:05:00.000Z" },
  { name: "Yesterday", time: "2026-12-21T17:52:00.000Z" },
  { name: "This year", time: "2026-03-08T14:05:00.000Z" },
  { name: "Another year", time: "2025-12-18T14:05:00.000Z" },
  { name: "Near midnight", time: "2026-12-22T01:30:00.000Z" },
] as const;
const FORMS = [
  { name: "LocalTime", Form: LocalTime },
  { name: "LocalDay", Form: LocalDay },
  { name: "LocalHour", Form: LocalHour },
] as const;

const meta = {
  title: "Cloud/Local time",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;

export const Forms: StoryObj<typeof meta> = {
  render: () => (
    <div className="min-h-dvh bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
      <LayerCard>
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>When</Table.Head>
              <Table.Head>UTC</Table.Head>
              {FORMS.map(({ name }) => (
                <Table.Head key={name}>{name}</Table.Head>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {TIMES.map(({ name, time }) => (
              <Table.Row key={name}>
                <Table.Cell>{name}</Table.Cell>
                <Table.Cell>{time.slice(0, 16)}</Table.Cell>
                {FORMS.map(({ name: form, Form }) => (
                  <Table.Cell key={form}>
                    <Form capabilities={storyCapabilities} strings={STRINGS} time={time} />
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </LayerCard>
    </div>
  ),
};
