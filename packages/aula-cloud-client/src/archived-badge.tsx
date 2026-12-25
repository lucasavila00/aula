// The mark of an archived project: on the home page, on each tab of the project, and on the top bar of its other pages.
import { Badge } from "@cloudflare/kumo";

export function ArchivedBadge() {
  return (
    <Badge variant="outline" className="flex-none">
      Archived
    </Badge>
  );
}
