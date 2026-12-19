// The top bar of the aula web apps: the name of the host with its link, the breadcrumbs of the
// page, and the signed-in user or the link to sign in. It draws only the data that it gets; the
// web app and the player import it, so the two bars are the same code. `current` is the last
// breadcrumb, with no link: the page of the web app, or the title of the video.

import { Fragment, type ReactNode } from "react";

import type { TopBarData } from "./parsers.ts";

/** What the bar shows, and what it does when the viewer signs out. */
export interface TopBarProps {
  readonly data: TopBarData;
  readonly current?: string | null | undefined;
  readonly onSignOut?: (() => void) | null | undefined;
}

export function TopBar({ data, current, onSignOut }: TopBarProps): ReactNode {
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
            <>
              <span className="aula-top-bar-name-user">{data.user}</span>
              {onSignOut == null ? null : (
                <button type="button" className="aula-top-bar-button" onClick={onSignOut}>
                  Sign out
                </button>
              )}
            </>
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
