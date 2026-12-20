// The top bar of the aula-cloud web app: the name of the host with its link, the breadcrumbs of
// the page, and the signed-in user's profile menu or the link to sign in. It draws only the data
// that it gets. `current` is the last breadcrumb, with no link: the page of the web app, or the
// title of the video. The profile menu shows who is signed in, the developer mode switch and, when
// the host has it, sign out.

import { Fragment, type KeyboardEvent, type ReactNode, useId, useState } from "react";

import type { TopBarData } from "./parsers.ts";

/** What the bar shows, and what it does when the viewer signs out or changes developer mode. */
export interface TopBarProps {
  readonly data: TopBarData;
  readonly current?: string | null | undefined;
  readonly onSignOut?: (() => void) | null | undefined;
  readonly onDeveloperModeChange?: ((developerMode: boolean) => void) | null | undefined;
}

const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
const BUTTON =
  "inline-flex h-8 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-kumo-default [font:inherit] no-underline whitespace-nowrap hover:bg-kumo-tint";

export function TopBar({ data, current, onSignOut, onDeveloperModeChange }: TopBarProps): ReactNode {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Escape") setOpen(false);
  };
  return (
    <header
      className={`aula-top-bar w-full min-h-12 border-b border-kumo-line bg-kumo-base font-app text-[14px] leading-5 font-medium text-kumo-default ${FOCUS}`}
    >
      <div className="mx-auto flex min-h-12 w-full max-w-[1360px] items-center gap-3 px-10 upto640:px-4">
        <nav
          className="flex min-w-0 flex-1 items-center gap-[6px] overflow-hidden whitespace-nowrap"
          aria-label="Breadcrumbs"
        >
          <a className="flex-none text-kumo-strong no-underline" href={data.home}>
            {data.name}
          </a>
          {data.trail.map((crumb, index) => (
            <Fragment key={`${crumb.href}-${String(index)}`}>
              <span className="flex-none text-kumo-subtle" aria-hidden="true">
                /
              </span>
              <a
                className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-kumo-subtle no-underline hover:text-kumo-default"
                href={crumb.href}
              >
                {crumb.label}
              </a>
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
            <div className="relative">
              <button
                type="button"
                className={`${BUTTON} gap-1 px-2`}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen((shown) => !shown)}
                onKeyDown={closeOnEscape}
              >
                <span className="max-w-[32vw] overflow-hidden text-ellipsis whitespace-nowrap text-kumo-subtle">
                  {data.user}
                </span>
                <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 flex-none text-kumo-subtle">
                  <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
              {open && (
                <div
                  id={menuId}
                  role="menu"
                  aria-label="Profile"
                  className="absolute top-[calc(100%_+_6px)] right-0 z-50 flex min-w-[220px] flex-col rounded-lg bg-kumo-base p-[6px] text-kumo-default shadow-[0_0_0_1px_oklch(14.5%_0_0/0.1),0_8px_24px_oklch(0%_0_0/0.12)]"
                  tabIndex={-1}
                  onKeyDown={closeOnEscape}
                >
                  <div className="flex flex-col gap-0.5 px-2 py-1.5">
                    <span className="wrap-anywhere font-semibold text-kumo-strong">{data.user}</span>
                    {data.email != null && data.email !== "" && data.email !== data.user && (
                      <span className="wrap-anywhere font-normal text-kumo-subtle">{data.email}</span>
                    )}
                  </div>
                  <div role="separator" className="my-1 -mx-1.5 h-px bg-kumo-line" />
                  <div className="flex min-h-8 items-center justify-between gap-4 px-2">
                    <span id={`${menuId}-developer-mode`}>Developer mode</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={data.developerMode}
                      aria-labelledby={`${menuId}-developer-mode`}
                      className="group relative inline-flex h-[18px] w-8 flex-none cursor-pointer items-center rounded-full border border-[oklch(48%_0_0/0.4)] bg-kumo-fill p-0 aria-checked:border-kumo-brand aria-checked:bg-kumo-brand"
                      onClick={() => onDeveloperModeChange?.(!data.developerMode)}
                    >
                      <span className="ml-0.5 block size-3 rounded-full bg-white transition-transform duration-150 ease-[ease] group-aria-checked:translate-x-[14px]" />
                    </button>
                  </div>
                  {onSignOut == null ? null : (
                    <>
                      <div role="separator" className="my-1 -mx-1.5 h-px bg-kumo-line" />
                      <button
                        type="button"
                        role="menuitem"
                        className="flex min-h-8 w-full cursor-pointer items-center rounded-[6px] border-0 bg-transparent px-2 text-left text-kumo-default [font:inherit] hover:bg-kumo-tint"
                        onClick={onSignOut}
                      >
                        Sign out
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : data.signIn != null ? (
            <a className={`${BUTTON} px-3`} href={data.signIn}>
              Sign in
            </a>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export { Parsers, type TopBarCrumb, type TopBarData } from "./parsers.ts";
