// The top bar of the aula web apps: the name of the host with its link, the breadcrumbs of the
// page, and the signed-in user's profile menu or the link to sign in. It draws only the data that
// it gets; the web app and the player import it, so the two bars are the same code. `current` is
// the last breadcrumb, with no link: the page of the web app, or the title of the video. The
// profile menu shows who is signed in, the developer mode switch and, when the host has it, sign
// out.

import { Fragment, type KeyboardEvent, type ReactNode, useId, useState } from "react";

import type { TopBarData } from "./parsers.ts";

/** What the bar shows, and what it does when the viewer signs out or changes developer mode. */
export interface TopBarProps {
  readonly data: TopBarData;
  readonly current?: string | null | undefined;
  readonly onSignOut?: (() => void) | null | undefined;
  readonly onDeveloperModeChange?: ((developerMode: boolean) => void) | null | undefined;
}

export function TopBar({ data, current, onSignOut, onDeveloperModeChange }: TopBarProps): ReactNode {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Escape") setOpen(false);
  };
  return (
    <header className="aula-top-bar">
      <div className="aula-top-bar-inner">
        <nav className="aula-top-bar-nav" aria-label="Breadcrumbs">
          <a className="aula-top-bar-name" href={data.home}>
            {data.name}
          </a>
          {data.trail.map((crumb, index) => (
            <Fragment key={`${crumb.href}-${String(index)}`}>
              <span className="aula-top-bar-separator" aria-hidden="true">
                /
              </span>
              <a className="aula-top-bar-link" href={crumb.href}>
                {crumb.label}
              </a>
            </Fragment>
          ))}
          {current != null && current !== "" && (
            <>
              <span className="aula-top-bar-separator" aria-hidden="true">
                /
              </span>
              <span className="aula-top-bar-current" aria-current="page">
                {current}
              </span>
            </>
          )}
        </nav>
        <div className="aula-top-bar-user">
          {data.user != null ? (
            <div className="aula-top-bar-profile">
              <button
                type="button"
                className="aula-top-bar-button aula-top-bar-profile-button"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen((shown) => !shown)}
                onKeyDown={closeOnEscape}
              >
                <span className="aula-top-bar-name-user">{data.user}</span>
                <svg viewBox="0 0 12 12" aria-hidden="true" className="aula-top-bar-chevron">
                  <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
              {open && (
                <div
                  id={menuId}
                  role="menu"
                  aria-label="Profile"
                  className="aula-top-bar-menu"
                  tabIndex={-1}
                  onKeyDown={closeOnEscape}
                >
                  <div className="aula-top-bar-menu-identity">
                    <span className="aula-top-bar-menu-name">{data.user}</span>
                    {data.email != null && data.email !== "" && data.email !== data.user && (
                      <span className="aula-top-bar-menu-email">{data.email}</span>
                    )}
                  </div>
                  <div role="separator" className="aula-top-bar-menu-separator" />
                  <div className="aula-top-bar-menu-row">
                    <span id={`${menuId}-developer-mode`}>Developer mode</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={data.developerMode}
                      aria-labelledby={`${menuId}-developer-mode`}
                      className="aula-top-bar-switch"
                      onClick={() => onDeveloperModeChange?.(!data.developerMode)}
                    >
                      <span className="aula-top-bar-switch-thumb" />
                    </button>
                  </div>
                  {onSignOut == null ? null : (
                    <>
                      <div role="separator" className="aula-top-bar-menu-separator" />
                      <button type="button" role="menuitem" className="aula-top-bar-menu-item" onClick={onSignOut}>
                        Sign out
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : data.signIn != null ? (
            <a className="aula-top-bar-button" href={data.signIn}>
              Sign in
            </a>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export { Parsers, type TopBarCrumb, type TopBarData } from "./parsers.ts";
