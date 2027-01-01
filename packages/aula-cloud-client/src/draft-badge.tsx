// The state of a draft in one badge: on the page of the draft, in the list of the drafts, and on the
// bar of its videos.
import { Badge } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import type { DraftState } from "./generated/contract.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function DraftBadge({
  strings,
  state,
  children,
}: {
  readonly strings: CloudStrings;
  readonly state: DraftState;
  /** The text, when it is not only the state. */
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <Badge
      className="max-w-full min-w-0 shrink"
      appearance="dot"
      variant={state === "open" ? "warning" : state === "published" ? "success" : "neutral"}
    >
      {children ?? strings.badges.draft[state]}
    </Badge>
  );
}
