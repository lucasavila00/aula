// A link to a page of the app that looks as a button. It is an `<a>`, so a middle click, Ctrl+click, "Open link in new tab"
// and "Copy link address" work (ADR 37).
import type { Capabilities } from "@beff/diy";
import { LinkButton, type LinkButtonProps } from "@cloudflare/kumo";
import { pushLink, type Target, visitLink } from "./inertia/react.tsx";

import type { CloudDecl } from "./app.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";

type Look = Pick<
  LinkButtonProps,
  "variant" | "size" | "shape" | "icon" | "className" | "title" | "aria-label" | "children"
>;

/** The look of Kumo's `LinkButton`, and the link and the click of `InertiaLink`. */
export function PageButton({
  capabilities,
  onPush,
  ...props
}: Look &
  Target<CloudDecl> & {
    readonly capabilities: Capabilities<CloudInertiaCapability>;
    /** The link is another state of the page on the screen: a plain click makes no request, and then runs this. */
    readonly onPush?: (() => void) | null | undefined;
  }) {
  const { href: _href, to: _to, params: _params, search: _search, ...look } = props;
  return (
    <LinkButton
      {...look}
      {...(onPush == null ? visitLink(capabilities, props) : pushLink(capabilities, props, onPush))}
    />
  );
}
