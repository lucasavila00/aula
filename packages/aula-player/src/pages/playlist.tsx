// The playlist of the video in the side column (side.tsx): its title, the position of the video in it, and its videos. On a wide
// screen, it is below the chapters: they keep the height that they need, and the playlist has the rest, or its share when the two
// are long. On a narrow screen, it is a row under the title, which opens the list. A playlist with one video shows nothing.
//
// Each video is a link to its page. A plain click plays the video in this document, as the end screen does (end-screen.tsx).

import { Loader } from "@cloudflare/kumo";
import { PlayIcon } from "@phosphor-icons/react";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { type CSSProperties, useRef, useState } from "react";

import { countText } from "aula-ui/numbers";
import { PlayLink, Thumbnail } from "aula-ui/playlist";

import type { Shell } from "../shell.ts";
import { fill } from "aula-ui/ui-catalog";
import { useReveal } from "./dom-effects.ts";
import { ListHead } from "./list-head.tsx";

/** The height of a row, and of the head with the space around the rows, in CSS pixels: the class names below have them. */
const [ROW, HEAD] = [60, 57];

/** The playlist of the video of the page. */
export function Playlist({ shell }: { shell: Pick<Shell, "side" | "strings" | "playback"> }) {
  const { playlist, chosen, opening } = useSelector(
    shell.side,
    (side) => ({ playlist: side.playlist, chosen: side.chosen, opening: side.opening }),
    { compare: shallow },
  );
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLLIElement>(null);
  const videos = playlist?.videos ?? [];
  const current = videos.findIndex((one) => one.localId === chosen);
  const shows = playlist != null && videos.length > 1 && current >= 0;
  useReveal(panel, row, shows ? `${String(current)} ${String(open)}` : null);
  if (!shows) return null;
  // The share of the playlist, when the chapters need more than the rest.
  const share: CSSProperties & Record<"--share", string> = {
    "--share": `min(${String(HEAD + ROW * videos.length)}px, 42dvh)`,
  };
  return (
    <nav
      aria-label={playlist.title}
      className="playlist flex flex-none flex-col border-kumo-line max-wide:-order-1 max-wide:border-t wide:min-h-0 wide:flex-[1_0_var(--share)] wide:border-t"
      style={share}
    >
      <ListHead
        name={playlist.title}
        place={fill(shell.strings.side.position, {
          number: countText(current + 1, shell.strings),
          count: countText(videos.length, shell.strings),
        })}
        panel="panel-playlist"
        open={open}
        onOpen={setOpen}
      />
      <div
        ref={panel}
        id="panel-playlist"
        className={`overflow-y-auto overscroll-contain max-wide:max-h-[50dvh] wide:min-h-0 wide:flex-1 ${open ? "" : "max-wide:hidden"}`}
      >
        <ol className="m-0 list-none px-2 py-1.5">
          {videos.map((video, at) => {
            const here = at === current;
            return (
              <li key={video.localId} ref={here ? row : null}>
                <PlayLink
                  video={video.localId}
                  href={video.link}
                  current={here}
                  onActivate={() => {
                    setOpen(false);
                    shell.playback.choose(video.localId);
                  }}
                  className={`flex h-[60px] items-center gap-3 rounded-md px-2 text-kumo-default no-underline focus-visible:-outline-offset-2 ${here ? "bg-kumo-tint" : "hover:bg-kumo-tint"}`}
                >
                  <span className="grid w-5 flex-none place-items-center text-[13px] tabular-nums">
                    {opening === video.localId ? (
                      <Loader size="sm" className="text-accent" aria-label={shell.strings.splash.loading} />
                    ) : here ? (
                      <PlayIcon weight="fill" aria-hidden="true" className="size-3.5 text-accent" />
                    ) : (
                      at + 1
                    )}
                  </span>
                  <Thumbnail video={video} className="w-[85px] flex-none rounded-md ring-1 ring-kumo-line" />
                  <span
                    className={`title line-clamp-2 min-w-0 flex-1 text-[14px] leading-5 wrap-anywhere ${here ? "font-semibold" : ""}`}
                  >
                    {video.title}
                  </span>
                </PlayLink>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
