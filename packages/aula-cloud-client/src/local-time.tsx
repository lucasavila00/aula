// The three forms of a time. The server gives each time in UTC. Each form shows it in the time zone of the person, and its
// title is the time in UTC. No other file has a `<time>` (ADR 37).
import type { Capabilities } from "@beff/diy";
import type { ReactNode } from "react";

import type { CalendarCapability } from "./capabilities.ts";
import { day, dayName, hour, shortTime } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

interface TimeProps {
  /** ISO 8601, UTC. */
  readonly time: string;
}

function Time({ time, children }: TimeProps & { readonly children: ReactNode }) {
  return (
    <time dateTime={time} title={shortTime(time)} className="whitespace-nowrap">
      {children}
    </time>
  );
}

/** The day and the hour: "Today, 14:05", "18 Dec, 14:05" or "18 Dec 2025, 14:05". */
export function LocalTime({
  capabilities,
  strings,
  time,
}: TimeProps & { readonly capabilities: Capabilities<CalendarCapability>; readonly strings: CloudStrings }) {
  const local = capabilities.calendar.local(time);
  return (
    <Time time={time}>
      {dayName(strings, local, capabilities.calendar.days())}, {hour(local)}
    </Time>
  );
}

/** The date only: "18 Dec" or "18 Dec 2025". */
export function LocalDay({
  capabilities,
  strings,
  time,
}: TimeProps & { readonly capabilities: Capabilities<CalendarCapability>; readonly strings: CloudStrings }) {
  return <Time time={time}>{day(strings, capabilities.calendar.local(time), capabilities.calendar.days())}</Time>;
}

/** The hour only, where a heading says the day: "14:05". */
export function LocalHour({
  capabilities,
  time,
}: TimeProps & { readonly capabilities: Capabilities<CalendarCapability> }) {
  return <Time time={time}>{hour(capabilities.calendar.local(time))}</Time>;
}
