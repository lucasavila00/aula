// Level 2 of the home page: a project is a white panel. Its header has the name, the counts, the
// link of its drafts and its menu. Its playlists are rows under the header.
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { plural } from "aula-cloud-core";
import { Icon } from "aula-ui/icon";

import type { ProjectData } from "./data.ts";
import { PlaylistRow } from "./playlist-row.tsx";

function ProjectMenu({ name }: { readonly name: string }) {
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            shape="square"
            icon={<Icon name="dots" className="size-5" />}
            aria-label={`More about ${name}`}
          />
        }
      />
      <DropdownMenu.Content align="end" sideOffset={6}>
        <DropdownMenu.Item>Rename</DropdownMenu.Item>
        <DropdownMenu.Item variant="danger">Archive</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}

export function ProjectPanel({ id, name, playlists }: ProjectData) {
  const videos = playlists.reduce((sum, playlist) => sum + playlist.videos.length, 0);
  return (
    <section
      aria-labelledby={`project-${id}`}
      className="overflow-hidden rounded-xl border border-page-fg-2/40 bg-kumo-base"
    >
      <header className="flex items-start gap-2 p-6 pr-4 upto640:p-4 upto640:pr-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={`project-${id}`} className="m-0 text-[24px] leading-8 font-bold tracking-tight upto640:text-[22px]">
            <a href={`#${id}`} className="text-kumo-default no-underline hover:underline">
              {name}
            </a>
          </h2>
          <p className="m-0 text-kumo-subtle">
            {videos === 0
              ? "Nothing is published yet. Publish a draft to show its videos here."
              : `${plural(playlists.length, "playlist", "playlists")} · ${plural(videos, "video", "videos")}`}
          </p>
        </div>
        <a
          href={`#${id}-drafts`}
          className="inline-flex h-9 items-center px-2 font-medium text-accent no-underline hover:underline"
        >
          Drafts
        </a>
        <ProjectMenu name={name} />
      </header>
      {playlists.map((playlist) => (
        <PlaylistRow key={playlist.id} {...playlist} />
      ))}
    </section>
  );
}
