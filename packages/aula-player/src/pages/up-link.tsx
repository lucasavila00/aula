// The way up from a page: from a video to the page of its playlist, and from a playlist to the page of
// all videos. It is a link of the router with the look of Kumo's quiet button.

import { LinkButton, type LinkButtonProps } from "@cloudflare/kumo";
import { createLink } from "@tanstack/react-router";

import { Icon } from "aula-ui/icon";

/** A Kumo button that is a link of the router. */
export const RouteButton = createLink(LinkButton);

/** With a `type` ("Playlist"), the link has that word before the name, and no "‹". */
const UpButton = ({
  children,
  type,
  ...link
}: Omit<LinkButtonProps, "type"> & { readonly type?: string | null | undefined }) => (
  <LinkButton
    {...link}
    variant="ghost"
    {...(type == null ? { icon: <Icon name="caret-left" className="size-4" /> } : {})}
    className="up-link -ml-2.5 max-w-full self-start px-2.5 text-kumo-subtle"
  >
    {type == null ? (
      <span className="truncate">{children}</span>
    ) : (
      <span className="truncate">
        {type} <span className="ml-0.5 font-semibold text-kumo-default">{children}</span>
      </span>
    )}
  </LinkButton>
);

export const UpLink = createLink(UpButton);
