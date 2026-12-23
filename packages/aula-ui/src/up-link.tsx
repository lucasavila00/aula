// The link up from a video to the page of its playlist, and from a playlist to the page of all videos: a
// link with the look of Kumo's quiet button. The player makes a link of its router from it, and the web
// app of aula-cloud has it in the bar over a video.

import { LinkButton, type LinkButtonProps } from "@cloudflare/kumo";

import { Icon } from "./icon.tsx";

/** With a `kind` ("Playlist"), the link has that word before the name, and no "‹". A phone does not show
 * the word. */
export const UpLink = ({
  children,
  kind,
  ...link
}: LinkButtonProps & { readonly kind?: string | null | undefined }) => (
  <LinkButton
    {...link}
    variant="ghost"
    {...(kind == null ? { icon: <Icon name="caret-left" className="size-4" /> } : {})}
    className="up-link -ml-2.5 max-w-[calc(100%+0.625rem)] self-start px-2.5 text-kumo-subtle"
  >
    {kind == null ? (
      <span className="truncate">{children}</span>
    ) : (
      <span className="truncate">
        <span className="mr-0.5 upto640:sr-only">{kind} </span>
        <span className="font-semibold text-kumo-default">{children}</span>
      </span>
    )}
  </LinkButton>
);
