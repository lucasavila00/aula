// The state of a draft in one badge: on the page of the draft, in the list of the drafts, and on the
// bar of its videos.
import { Badge } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import type { DraftState } from "./generated/contract.ts";

/** The words of a state, and the same words on a page that is not of the draft. */
export const DRAFT_STATE: { readonly [State in DraftState]: { readonly alone: string; readonly ofDraft: string } } = {
  open: { alone: "Not published", ofDraft: "Draft, not published" },
  published: { alone: "Published", ofDraft: "Draft, published" },
  closed: { alone: "Closed", ofDraft: "Draft, closed" },
};

export function DraftBadge({
  state,
  children,
}: {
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
      {children ?? DRAFT_STATE[state].alone}
    </Badge>
  );
}
