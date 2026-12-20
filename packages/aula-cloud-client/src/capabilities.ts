// The capabilities of the web app (ADR 19): only the Inertia capability of `cloudApp`, over
// Inertia's router. The entry (main.tsx) makes the bag one time, `resolve` gives it to each page as
// its `capabilities` prop, and each component passes it down (ADR 35).

import type { CloudDecl } from "aula-cloud-core";
import type { InertiaCapability } from "aula-inertia/react";

/** The visits and the actions of the web app. */
export type CloudInertiaCapability = InertiaCapability<CloudDecl>;
