// The link up from a video to the page of its playlist, and from a playlist to the page of all videos: a
// link with the look of Kumo's quiet button. The player makes a link of its router from it.

import { LinkButton, type LinkButtonProps } from "@cloudflare/kumo";
import { CaretLeftIcon } from "@phosphor-icons/react";

export const UpLink = ({ children, ...link }: LinkButtonProps) => (
  <LinkButton
    {...link}
    variant="ghost"
    icon={<CaretLeftIcon aria-hidden="true" className="size-4" />}
    className="up-link -ml-2.5 max-w-[calc(100%+0.625rem)] self-start px-2.5 text-kumo-subtle"
  >
    <span className="truncate">{children}</span>
  </LinkButton>
);
