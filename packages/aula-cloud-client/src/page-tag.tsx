// The tag of a page that not each person sees: only an organization admin and the owner have it, or it is a page of code
// mode (ADR 41 and ADR 65). It has its words beside the title of the page. In the tab that opens the page it is only an
// icon, so that all the tabs have a place. A page of each person has no tag, and the pages of the Install Admin Panel have
// none: they have the title of the panel.
import { Badge, Tooltip } from "@cloudflare/kumo";
import { CodeIcon, ShieldCheckIcon } from "@phosphor-icons/react";

import type { CloudDecl } from "./app.ts";

export type PageKind = "admin" | "codeMode";

type Kinds = { readonly [Page in keyof CloudDecl["pages"]]?: PageKind | null | undefined };

/** The kind of each page that has one. The tabs and the titles read it here. */
export const PAGE_KIND = {
  "/{org}/people": "admin",
  "/{org}/settings": "admin",
  "/{org}/runs": "codeMode",
  "/{org}/projects/{address}/runs": "codeMode",
  "/{org}/projects/{address}/runs/{run}": "codeMode",
  "/{org}/projects/{address}/commits/{...branch}": "codeMode",
  "/{org}/projects/{address}/commit/{commit}": "codeMode",
  "/{org}/projects/{address}/tree": "codeMode",
  "/{org}/projects/{address}/tree/{...path}": "codeMode",
  "/{org}/projects/{address}/blob/{...path}": "codeMode",
} as const satisfies Kinds;

const KINDS: Kinds = PAGE_KIND;
/** The kind of the page `to`. Null: each person sees it. */
export const kindOf = (to: keyof CloudDecl["pages"]): PageKind | null | undefined => KINDS[to];

const TAG = {
  admin: { word: "Organization admin", variant: "info", Icon: ShieldCheckIcon, color: "text-kumo-info" },
  codeMode: { word: "Code mode", variant: "outline", Icon: CodeIcon, color: "text-kumo-subtle" },
} as const;

/** The words of the tag, for the name of a tab. */
export const tagWord = (kind: PageKind): string => TAG[kind].word;

export function PageTag({ kind, place }: { readonly kind: PageKind; readonly place: "title" | "tab" }) {
  const { word, variant, Icon, color } = TAG[kind];
  if (place === "tab")
    return (
      <Tooltip content={word} render={<span role="img" aria-label={word} className={`flex flex-none ${color}`} />}>
        <Icon size={16} aria-hidden="true" />
      </Tooltip>
    );
  return (
    <Badge variant={variant} icon={<Icon aria-hidden="true" />} className="flex-none">
      {word}
    </Badge>
  );
}
