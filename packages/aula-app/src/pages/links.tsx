// The links of the page that move in the app (#1281): the view switch, the rows of the playlist of
// the article and its chapter rows. Each is a plain `<a>` with the URL of its place from the site
// root (the page pins its `<base href>` there), so the browser can open it in a new tab. A plain
// click moves through the router, with no load of the page.

import { useRouter } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";

import { viewHref, type ViewName } from "@beff/aula-video";

/** The route id of the article: the side column reads its data. */
export const ARTICLE_ROUTE = "/$video/article";

/** A place to go: the view `view` of the video `video`, at the section `hash` (none: the top). */
export interface Target {
  video: string;
  view: ViewName;
  hash?: string;
}

/** The URL of `target` from the site root. */
const targetHref = ({ video, view, hash }: Target): string =>
  `${viewHref(video, view)}${hash === undefined ? "" : `#${hash}`}`;

/** True for a click that the page handles: the main button, with no key that opens another tab or
 * window. */
const plainClick = (event: MouseEvent): boolean =>
  event.button === 0 && !event.defaultPrevented && !(event.metaKey || event.altKey || event.ctrlKey || event.shiftKey);

/** A link to `target` that moves in the app. */
export function RouteLink(props: {
  target: Target;
  className?: string;
  label?: string;
  describedBy?: string;
  current?: "page" | "true";
  dataId?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { target } = props;
  const go = (event: MouseEvent): void => {
    if (!plainClick(event)) return;
    event.preventDefault();
    const params = { video: target.video };
    if (target.view === "video") void router.navigate({ to: "/$video/", params });
    else if (target.hash === undefined) void router.navigate({ to: "/$video/article/", params });
    else void router.navigate({ to: "/$video/article/", params, hash: target.hash });
  };
  return (
    <a
      href={targetHref(target)}
      className={props.className}
      aria-label={props.label}
      aria-describedby={props.describedBy}
      aria-current={props.current}
      data-id={props.dataId}
      onClick={go}
    >
      {props.children}
    </a>
  );
}
