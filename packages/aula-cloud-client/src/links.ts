// A link of the web app that the Worker gave as text (the top bar, the video links, the changes):
// `linkAt` of `cloudApp` reads it back into a typed link, for `Link` and `navigate` of aula-inertia.

import type { Capabilities } from "@beff/diy";
import { cloudApp, type CloudDecl } from "aula-cloud-core";
import type { Link } from "aula-inertia";
import { navigate } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** The link of the page at `href`. A text that is no page of the app is an error of the Worker. */
export function pageLink(href: string): Link<CloudDecl> {
  const link = cloudApp.linkAt(href);
  if (link == null) throw new Error(`the link ${href} is no page of the web app`);
  return link;
}

/** A visit of the page at `href`. */
export function visitHref(capabilities: Capabilities<CloudInertiaCapability>, href: string): void {
  navigate(capabilities, pageLink(href));
}
