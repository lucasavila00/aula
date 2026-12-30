// A link in a text to a page of the app. It is the text form of `PageButton`: the look of Kumo's plain `Link`, and the address
// and the click of `InertiaLink`. A row that opens a page has a `RowLink` (link-row.tsx).
import type { Capabilities } from "@beff/diy";
import { Link } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import type { CloudDecl } from "./app.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { InertiaLink, type Target } from "./inertia/react.tsx";

export function PageLink({
  capabilities,
  className,
  title,
  children,
  ...target
}: Target<CloudDecl> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The size and the weight of the text, and its place. */
  readonly className?: string | null | undefined;
  /** The full text, when `children` is short. */
  readonly title?: string | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Link
      variant="plain"
      {...(className != null && { className })}
      {...(title != null && { title })}
      render={<InertiaLink capabilities={capabilities} {...target} />}
    >
      {children}
    </Link>
  );
}
