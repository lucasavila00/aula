// Who can watch the published videos of a project: the label that a member sees beside the name of a project.
import { Badge } from "@cloudflare/kumo";
import { GlobeIcon, LinkSimpleIcon, LockSimpleIcon } from "@phosphor-icons/react";

import type { Visibility } from "./generated/contract.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** A blue label: a person outside the organization can watch. */
const LOOK = {
  private: { Icon: LockSimpleIcon, variant: "outline" },
  "public-unlisted": { Icon: LinkSimpleIcon, variant: "info" },
  "public-listed": { Icon: GlobeIcon, variant: "info" },
} as const;

export function VisibilityBadge({
  strings,
  visibility,
}: {
  readonly strings: CloudStrings;
  readonly visibility: Visibility;
}) {
  const { Icon, variant } = LOOK[visibility];
  return (
    <Badge variant={variant} icon={<Icon aria-hidden="true" />}>
      {strings.badges.visibility[visibility]}
    </Badge>
  );
}
