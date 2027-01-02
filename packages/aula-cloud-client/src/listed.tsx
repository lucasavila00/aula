// The videos of a listed project for a person with no sign-in, in the lists of aula-ui: no menu, no draft and no issue.
import type { Capabilities } from "@beff/diy";
import { navigate } from "aula-inertia/react";
import { Playlists } from "aula-ui/playlist";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ListedProject } from "./generated/contract.ts";
import { playlistStrings, videoOfList } from "./project.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The playlists of a listed project, one row for each. */
export function ListedRows({
  capabilities,
  strings,
  project: { address, playlists },
  headingLevel,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  readonly project: ListedProject;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  return (
    <Playlists
      playlists={playlists.map((one, at) => ({
        id: `${address}-${String(at)}`,
        title: one.title,
        videos: one.videos.map((video) => videoOfList(strings, video, true)),
      }))}
      strings={playlistStrings(strings)}
      headingLevel={headingLevel}
      onPlay={(video) => navigate(capabilities, { href: video.href })}
    />
  );
}
