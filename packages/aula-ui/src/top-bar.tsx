// The top bar of the aula-cloud web app: the name of the host with its link, the breadcrumbs of
// the page, and the signed-in user's profile menu or the link to sign in. It draws only the data
// that it gets. `current` is the last breadcrumb, with no link: the page of the web app, or the
// title of the video. The profile menu is Kumo's `DropdownMenu`: who is signed in, the Developer mode switch and,
// when the host has it, sign out. A plain click on the home link or a breadcrumb calls the host's
// `onNavigate` when it gives one (the web app makes it an Inertia visit); the link to sign in is
// the browser's.

import { DropdownMenu, Switch } from "@cloudflare/kumo";
import { Fragment, type ReactNode } from "react";

import type { TopBarData } from "./parsers.ts";
import { Anchor } from "./playlist.tsx";

/** What the bar shows, and what it does when the viewer follows a link of the app, signs out or
 * changes developer mode. */
export interface TopBarProps {
  readonly data: TopBarData;
  readonly current?: string | null | undefined;
  readonly onNavigate?: ((href: string) => void) | null | undefined;
  readonly onSignOut?: (() => void) | null | undefined;
  readonly onDeveloperModeChange?: ((developerMode: boolean) => void) | null | undefined;
}

const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
const BUTTON =
  "inline-flex h-8 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-kumo-default [font:inherit] no-underline whitespace-nowrap hover:bg-kumo-tint";

export function TopBar({ data, current, onNavigate, onSignOut, onDeveloperModeChange }: TopBarProps): ReactNode {
  const follow = (href: string) => (onNavigate == null ? null : () => onNavigate(href));
  return (
    <header
      className={`aula-top-bar w-full min-h-12 border-b border-kumo-line bg-kumo-base font-app text-[14px] leading-5 font-medium text-kumo-default ${FOCUS}`}
    >
      <div className="mx-auto flex min-h-12 w-full max-w-[1360px] items-center gap-3 px-10 upto640:px-4">
        <nav
          className="flex min-w-0 flex-1 items-center gap-[6px] overflow-hidden whitespace-nowrap"
          aria-label="Breadcrumbs"
        >
          <Anchor className="flex-none text-kumo-strong no-underline" href={data.home} onActivate={follow(data.home)}>
            {data.name}
          </Anchor>
          {data.trail.map((crumb, index) => (
            <Fragment key={`${crumb.href}-${String(index)}`}>
              <span className="flex-none text-kumo-subtle" aria-hidden="true">
                /
              </span>
              <Anchor
                className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-kumo-subtle no-underline hover:text-kumo-default"
                href={crumb.href}
                onActivate={follow(crumb.href)}
              >
                {crumb.label}
              </Anchor>
            </Fragment>
          ))}
          {current != null && current !== "" && (
            <>
              <span className="flex-none text-kumo-subtle" aria-hidden="true">
                /
              </span>
              <span
                className="flex-none max-w-[40vw] min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-kumo-strong"
                aria-current="page"
              >
                {current}
              </span>
            </>
          )}
        </nav>
        <div className="ml-auto flex flex-none items-center gap-2">
          {data.user != null ? (
            <DropdownMenu>
              <DropdownMenu.Trigger className={`${BUTTON} gap-1 px-2`}>
                <span className="max-w-[32vw] overflow-hidden text-ellipsis whitespace-nowrap text-kumo-subtle">
                  {data.user}
                </span>
                <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 flex-none text-kumo-subtle">
                  <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </DropdownMenu.Trigger>
              {/* Portal, Positioner and Popup, not Content: the name of the menu goes on the popup. */}
              <DropdownMenu.Portal>
                <DropdownMenu.Positioner align="end" sideOffset={6}>
                  <DropdownMenu.Popup aria-label="Profile" className="min-w-[220px]">
                    <DropdownMenu.Group>
                      <DropdownMenu.Label className="flex flex-col gap-0.5">
                        <span className="wrap-anywhere text-kumo-strong">{data.user}</span>
                        {data.email != null && data.email !== "" && data.email !== data.user && (
                          <span className="wrap-anywhere font-normal text-kumo-subtle">{data.email}</span>
                        )}
                      </DropdownMenu.Label>
                    </DropdownMenu.Group>
                    <DropdownMenu.Separator />
                    {/* A menu item that holds Kumo's Switch. The switch has no handler and no tab stop: a
                        click on it goes up to the item, and the item (click, Space or Enter) changes the
                        mode once. On, the switch has aula's accent, not Kumo's blue. */}
                    <DropdownMenu.Item
                      aria-label="Developer mode"
                      closeOnClick={false}
                      className="justify-between gap-4"
                      onClick={() => onDeveloperModeChange?.(!data.developerMode)}
                    >
                      Developer mode
                      <Switch
                        size="sm"
                        checked={data.developerMode}
                        tabIndex={-1}
                        aria-label="Developer mode"
                        className="aria-checked:bg-kumo-brand aria-checked:ring-kumo-brand"
                      />
                    </DropdownMenu.Item>
                    {onSignOut == null ? null : (
                      <>
                        <DropdownMenu.Separator />
                        <DropdownMenu.Item onClick={onSignOut}>Sign out</DropdownMenu.Item>
                      </>
                    )}
                  </DropdownMenu.Popup>
                </DropdownMenu.Positioner>
              </DropdownMenu.Portal>
            </DropdownMenu>
          ) : data.signIn != null ? (
            <Anchor className={`${BUTTON} px-3`} href={data.signIn}>
              Sign in
            </Anchor>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export { Parsers, type TopBarCrumb, type TopBarData } from "./parsers.ts";
