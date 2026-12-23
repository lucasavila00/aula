// The top bar of the mock: the mark of aula (the list of the projects), one link to the level above
// the page, and the avatar. It has no options menu: the actions of a page are on the page.
//
// The bar never has the name of the page itself: the head of the page (level-head.tsx), or the
// player, says it. So each name is on the screen one time for each thing that it names.
import type { Capabilities } from "@beff/diy";
import { DropdownMenu } from "@cloudflare/kumo";
import type { DraftState } from "aula-cloud-core";
import { Link } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";

import type { CloudInertiaCapability } from "../../../../aula-cloud-client/src/capabilities.ts";
import { pageLink } from "../../../../aula-cloud-client/src/links.ts";
import { DraftBadge } from "./draft-badge.tsx";

/** The level above a page: its type, its name, and its link. The list of the projects has no name. */
export interface UpLevel {
  readonly type: "Projects" | "Project" | "Draft";
  readonly name?: string | null | undefined;
  readonly href: string;
  /** The state of the draft above a video. */
  readonly state?: DraftState | null | undefined;
}

export function LevelBar({
  capabilities,
  up,
  full,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** Without it, the page is the list of the projects: nothing is above it. */
  readonly up?: UpLevel | null | undefined;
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
                  {/* On a phone the type and the state are above the name, as in the head of a page:
                      the name has the full width of the bar. */}
                  <span className="contents upto640:flex upto640:h-5 upto640:items-center upto640:gap-1.5 upto640:text-[12px] upto640:leading-4">
                    <span className="flex-none text-kumo-subtle">{up.type}</span>
                    {up.state != null && (
                      <span className="order-last ml-1 flex flex-none upto640:ml-0 upto640:[&>*]:px-0 upto640:[&>*]:ring-0">
                        <DraftBadge state={up.state} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 truncate font-semibold upto640:max-w-full upto640:leading-[18px]">
                    {up.name}
                  </span>
                </span>
              )}
            </Link>
          )}
        </nav>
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
    </header>
  );
}
