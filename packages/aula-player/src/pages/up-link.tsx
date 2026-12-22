// The way up from a page: from a video to the page of its playlist, and from a playlist to the page of
// all videos. It is a link of the router with the look of Kumo's quiet button.

import { LinkButton, type LinkButtonProps } from "@cloudflare/kumo";
import { createLink } from "@tanstack/react-router";

import { Icon } from "aula-ui/icon";

/** A Kumo button that is a link of the router. */
export const RouteButton = createLink(LinkButton);

const UpButton = ({ children, ...link }: LinkButtonProps) => (
  <LinkButton
    {...link}
    variant="ghost"
    icon={<Icon name="caret-left" className="size-4" />}
    className="up-link -ml-2.5 max-w-full self-start px-2.5 text-kumo-subtle"
  >
    <span className="truncate">{children}</span>
  </LinkButton>
);

export const UpLink = createLink(UpButton);
