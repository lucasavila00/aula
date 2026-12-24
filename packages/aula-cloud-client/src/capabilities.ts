// The capabilities of the web app (ADR 19): the Inertia capability of `cloudApp`, over Inertia's
// router, the network, the clipboard, the setting Appearance and the calendar. The entry (main.tsx) makes the bag one time, `resolve` gives it to
// each page as its `capabilities` prop, and each component passes it down (ADR 35).

import type { Capability } from "@beff/diy";
import type { InertiaCapability } from "aula-inertia/react";

import type { CloudDecl } from "./app.ts";
import type { Appearance } from "./appearance.ts";
import type { Calendar } from "./calendar.ts";

/** The visits and the actions of the web app. */
export type CloudInertiaCapability = InertiaCapability<CloudDecl>;

/** The network: the `fetch` of the browser. The git views read the server with it. */
export type HttpCapability = Capability<"http", Window["fetch"]>;

/** The clipboard of the browser. */
export type ClipboardCapability = Capability<"clipboard", { writeText(text: string): Promise<void> }>;

/** The setting Appearance: light or dark. */
export type AppearanceCapability = Capability<"appearance", Appearance>;

/** The time zone of the person, and the day of now. */
export type CalendarCapability = Capability<"calendar", Calendar>;

/** What a page with no git view uses. */
export type CloudShellCapability =
  | CloudInertiaCapability
  | ClipboardCapability
  | AppearanceCapability
  | CalendarCapability;

/** The bag of the web app. */
export type CloudAppCapability = CloudShellCapability | HttpCapability;
