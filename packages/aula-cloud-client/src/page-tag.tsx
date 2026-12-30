// The tag of a page that not each person sees: only an organization admin and the owner have it, or it is a page of code mode (ADR 41 and ADR 65). It is
// in the tab that opens the page, and beside the title of the page. A page of each person has no tag, and the
// pages of the Install Admin Panel have none: they have the title of the panel.
import { Badge } from "@cloudflare/kumo";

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
  admin: { word: "Organization admin", variant: "info" },
  codeMode: { word: "Code mode", variant: "outline" },
} as const;

export function PageTag({ kind }: { readonly kind: PageKind }) {
  const { word, variant } = TAG[kind];
  return (
    <Badge variant={variant} className="flex-none">
      {word}
    </Badge>
  );
}
