// A time in the time zone of the person: "Today, 14:05". Its title is the time in UTC.
import type { Capabilities } from "@beff/diy";

import type { CalendarCapability } from "./capabilities.ts";
import { dayName, hour, shortTime } from "./page-texts.ts";

export function LocalTime({
  capabilities,
  time,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
  /** ISO 8601, UTC. */
  readonly time: string;
}) {
  const local = capabilities.calendar.local(time);
  return (
    <time dateTime={time} title={shortTime(time)} className="whitespace-nowrap">
      {dayName(local.slice(0, 10), capabilities.calendar.days())}, {hour(local)}
    </time>
  );
}
