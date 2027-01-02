// The capabilities of the web app (ADR 19): the Inertia capability of `cloudApp`, over Inertia's
// router, the network, the clipboard, the setting Appearance, the texts that are not sent, the calendar and the timer. The entry (main.tsx) makes the bag one time, `resolve` gives it to
// each page as its `capabilities` prop, and each component passes it down (ADR 35).

import type { Capability } from "@beff/diy";
import type { InertiaCapability } from "aula-inertia/react";

import type { CloudDecl } from "./app.ts";
import type { Appearance } from "./appearance.ts";
import type { Calendar } from "./calendar.ts";
import type { Texts } from "./texts.ts";
import type { Timer } from "./timer.ts";

/** The visits and the actions of the web app. */
export type CloudInertiaCapability = InertiaCapability<CloudDecl>;

/** The network: the `fetch` of the browser. With it a page asks the server for JSON, with no visit. */
export type FetchCapability = Capability<"http", Window["fetch"]>;

/** The clipboard of the browser. */
export type ClipboardCapability = Capability<"clipboard", { writeText(text: string): Promise<void> }>;

/** The setting Appearance: light or dark. */
export type AppearanceCapability = Capability<"appearance", Appearance>;

/** The texts that a person wrote and did not send. */
export type TextsCapability = Capability<"texts", Texts>;

/** The time zone of the person, and the day of now. */
export type CalendarCapability = Capability<"calendar", Calendar>;

/** The timer of the browser. */
export type TimerCapability = Capability<"timer", Timer>;

/** What each page uses. */
export type CloudShellCapability = CloudInertiaCapability | ClipboardCapability | TextsCapability;

/** The bag of the web app. */
export type CloudAppCapability =
  | CloudShellCapability
  | AppearanceCapability
  | FetchCapability
  | CalendarCapability
  | TimerCapability;
