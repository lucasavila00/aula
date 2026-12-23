// The state of a draft in one badge, the same on the page of the draft and above its videos.
import { Badge } from "@cloudflare/kumo";
import type { DraftState } from "aula-cloud-core";

const LABEL: { readonly [State in DraftState]: string } = {
  open: "Not published",
  published: "Published",
  closed: "Closed",
};

export function DraftBadge({ state }: { readonly state: DraftState }) {
  return (
    <Badge appearance="dot" variant={state === "open" ? "warning" : state === "published" ? "success" : "secondary"}>
      {LABEL[state]}
    </Badge>
  );
}
