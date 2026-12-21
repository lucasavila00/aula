// The capabilities of the web app (ADR 19): the Inertia capability of `cloudApp`, over Inertia's
// router, the network and the clipboard. The entry (main.tsx) makes the bag one time, `resolve` gives it to
// each page as its `capabilities` prop, and each component passes it down (ADR 35).

import type { Capability } from "@beff/diy";
import type { CloudDecl } from "aula-cloud-core";
import type { InertiaCapability } from "aula-inertia/react";

/** The visits and the actions of the web app. */
export type CloudInertiaCapability = InertiaCapability<CloudDecl>;

/** The network: the `fetch` of the browser. The git views read the Worker with it. */
export type HttpCapability = Capability<"http", typeof fetch>;

/** The clipboard of the browser. */
type ClipboardCapability = Capability<"clipboard", { writeText(text: string): Promise<void> }>;

/** The bag of the web app: what each page gets. */
export type CloudAppCapability = CloudInertiaCapability | HttpCapability | ClipboardCapability;
