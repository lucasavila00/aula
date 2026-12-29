// Who can watch the published videos of a project: the words of the values of Visibility, what each
// means, and the label that a member sees beside the name of a project.
import { Badge } from "@cloudflare/kumo";
import { GlobeIcon, LinkSimpleIcon, LockSimpleIcon } from "@phosphor-icons/react";

import type { Visibility } from "./generated/contract.ts";

/** In the order of the select. */
export const VISIBILITY: Readonly<Record<Visibility, string>> = {
  private: "Private",
  "public-unlisted": "Unlisted",
  "public-listed": "Public",
};

/** What each value means. */
export const VISIBILITY_MEANS: Readonly<Record<Visibility, string>> = {
  private: "Only members of the organization can watch.",
  "public-unlisted": "Anyone with the link can watch.",
  "public-listed": "Anyone can find and watch the published videos.",
};

/** A blue label: a person outside the organization can watch. */
const LOOK = {
  private: { Icon: LockSimpleIcon, variant: "outline" },
  "public-unlisted": { Icon: LinkSimpleIcon, variant: "info" },
  "public-listed": { Icon: GlobeIcon, variant: "info" },
} as const;

export function VisibilityBadge({ visibility }: { readonly visibility: Visibility }) {
  const { Icon, variant } = LOOK[visibility];
  return (
    <Badge variant={variant} icon={<Icon aria-hidden="true" />}>
      {VISIBILITY[visibility]}
    </Badge>
  );
}
