// The mark of an archived project: on the home page, on each tab of the project, and on the top bar of its other pages.
import { Badge } from "@cloudflare/kumo";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function ArchivedBadge({ strings }: { readonly strings: CloudStrings }) {
  return (
    <Badge variant="outline" className="flex-none">
      {strings.badges.archived}
    </Badge>
  );
}
