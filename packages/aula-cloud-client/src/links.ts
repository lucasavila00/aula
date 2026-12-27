import type { Capabilities } from "@beff/diy";
import { navigate } from "aula-inertia/react";
import type { MouseEvent } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** Follows a link with an Inertia visit, unless a key or another button asks the browser for a
 * new tab or window: for a Kumo `LinkButton`, which renders its own anchor. */
export function follow(
  capabilities: Capabilities<CloudInertiaCapability>,
  event: MouseEvent<HTMLAnchorElement>,
  href: string,
): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(capabilities, { href });
}
