// The top bar of the mock: the mark of aula (the list of the projects), one link to the level above
// the page, and the avatar. It has no options menu: the actions of a page are on the page.
//
// On a video of a draft, the bar has the state of the draft and the way to it at the right.
//
// The bar never has the name of the page itself: the head of the page (level-head.tsx), or the
// player, says it. So each name is on the screen one time for each thing that it names.
import type { Capabilities } from "@beff/diy";
import { DropdownMenu, LinkButton } from "@cloudflare/kumo";
import type { DraftState } from "aula-cloud-core";
import { Link } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";

import type { CloudInertiaCapability } from "../../../../aula-cloud-client/src/capabilities.ts";
import { pageLink, visitHref } from "../../../../aula-cloud-client/src/links.ts";
import { DRAFT_STATE, DraftBadge } from "./draft-badge.tsx";

/** The level above a page: its type, its name, and its link. The list of the projects has no name. */
export interface UpLevel {
  readonly type: "Projects" | "Project";
  readonly name?: string | null | undefined;
  readonly href: string;
}

/** The draft of the video of the page. */
export interface BarDraft {
  readonly href: string;
  readonly state: DraftState;
}

/** What an open draft has on the bar of its video: its state, and the one large button. */
function OpenDraft({
  capabilities,
  href,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly href: string;
}) {
  return (
    <>
      <DraftBadge state="open">{DRAFT_STATE.open.ofDraft}</DraftBadge>
      <LinkButton
        variant="primary"
        size="sm"
        className="h-8 px-3 text-[14px]"
        href={href}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          visitHref(capabilities, href);
        }}
      >
        Review and publish
      </LinkButton>
    </>
  );
}

export function LevelBar({
  capabilities,
  up,
  draft,
  full,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** Without it, the page is the list of the projects: nothing is above it. */
  readonly up?: UpLevel | null | undefined;
  /** On a video of a draft: what the video is, and the way to its draft. */
  readonly draft?: BarDraft | null | undefined;
  /** The bar of the player has the margins of the player, and not of a page. */
  readonly full?: boolean | null | undefined;
}) {
  return (
    <header className="w-full border-b border-kumo-line bg-kumo-base font-app text-[14px] leading-5 text-kumo-default">
      <div
        className={`flex h-12 w-full items-center gap-2 ${full === true ? "px-4 medium:px-aula-6 wide:px-aula-3" : "mx-auto max-w-[1360px] px-10 upto640:px-4"}`}
      >
        <Link
          capabilities={capabilities}
          to="/"
          aria-label="Home"
          className="-ml-1.5 inline-flex size-8 flex-none items-center justify-center rounded-md text-kumo-default hover:bg-kumo-tint"
        >
          <Icon name="aula" className="size-5 -translate-y-0.5" />
        </Link>
        <nav aria-label="Up" className="flex min-w-0 flex-1">
          {up != null && (
            <Link
              capabilities={capabilities}
              {...pageLink(up.href)}
              className="flex h-9 min-w-0 items-center gap-1.5 rounded-md upto640:h-11 pr-2.5 pl-1.5 text-kumo-default no-underline hover:bg-kumo-tint"
            >
              <Icon name="caret-left" className="size-4 flex-none" />
              {up.name == null ? (
                <span className="font-semibold">{up.type}</span>
              ) : (
                <span className="flex min-w-0 items-center gap-x-1.5 upto640:flex-col upto640:items-start">
                  {/* On a phone the type is above the name: the name has the full width. */}
                  <span className="flex-none text-kumo-subtle upto640:text-[12px] upto640:leading-4">{up.type}</span>
                  <span className="min-w-0 truncate font-semibold upto640:max-w-full upto640:leading-[18px]">
                    {up.name}
                  </span>
                </span>
              )}
            </Link>
          )}
        </nav>
        {draft != null && draft.state !== "open" && (
          <Link
            capabilities={capabilities}
            {...pageLink(draft.href)}
            className="flex-none pr-2 text-kumo-link hover:underline"
          >
            {DRAFT_STATE[draft.state].ofDraft}
          </Link>
        )}
        {draft?.state === "open" && (
          <div className="flex flex-none items-center gap-3 pr-1 upto640:hidden">
            <OpenDraft capabilities={capabilities} href={draft.href} />
          </div>
        )}
        <DropdownMenu>
          <DropdownMenu.Trigger
            className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-kumo-brand p-0 text-[12px] leading-none font-semibold text-white"
            aria-label="ana@acme.test"
          >
            A
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end" sideOffset={6}>
            <DropdownMenu.Item>Code mode</DropdownMenu.Item>
            <DropdownMenu.Item>About</DropdownMenu.Item>
            <DropdownMenu.Item>Sign out</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu>
      </div>
      {/* A phone has no space for the state and the button beside the name: they have their own line. */}
      {draft?.state === "open" && (
        <div className="open-draft hidden h-12 items-center justify-between gap-3 border-t border-kumo-hairline px-4 upto640:flex">
          <OpenDraft capabilities={capabilities} href={draft.href} />
        </div>
      )}
    </header>
  );
}
