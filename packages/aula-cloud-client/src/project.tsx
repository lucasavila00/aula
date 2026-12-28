// The parts of a project that its panel on the home page and its own page share: the lines under its name, and its
// playlists (`Playlists` of aula-ui).
import type { Capabilities } from "@beff/diy";
import { LayerCard, LinkButton, Tooltip } from "@cloudflare/kumo";
import type { PageLink } from "aula-inertia";
import { InertiaLink, navigate } from "aula-inertia/react";
import { clockOf } from "aula-ui/clock";
import { Playlists, type PlaylistStrings, type PlaylistVideo } from "aula-ui/playlist";
import type { ReactNode } from "react";

import type { CloudDecl } from "./app.ts";
import type { ProjectCounts, ProjectRow, Video } from "./generated/contract.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { DoneByLine } from "./done-by.tsx";
import { countLine, plural } from "./page-texts.ts";
import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { LostIssues } from "./issues.tsx";
import { follow } from "./links.ts";
import { PromptMenu } from "./prompt-menu.tsx";
import { PLAYLIST_PROMPTS, quoted, VIDEO_PROMPTS } from "./prompts.ts";
import type { FoundParts, ShownPlaylist, ShownProject } from "./search.ts";
import { CodeId } from "./videos.tsx";
import { WordCount } from "./word-count.tsx";

/** The strings of the lists of playlists. */
export const PLAYLIST_STRINGS: PlaylistStrings = {
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  videosCount: (count) => plural(count, "video", "videos"),
  someVideosCount: (count, total) => `${String(count)} of ${plural(total, "video", "videos")}`,
  chaptersCount: (count) => plural(count, "chapter", "chapters"),
};

/** A video, for the lists of aula-ui. Only a page for a person with no sign-in shows its length. */
export const videoOfList = (
  { video, title, chapters, seconds, link, still }: Video,
  showLength: boolean,
): PlaylistVideo => ({
  id: video,
  title,
  chapters,
  length: showLength ? clockOf(seconds) : null,
  href: link,
  still,
});

/** The lines under the name of a project: a text of its videos and its address, then who archived it. None of them: nothing. */
function ProjectLines({
  text,
  address,
  archived,
}: {
  readonly text: string | null | undefined;
  readonly address: ReactNode;
  readonly archived: ProjectRow["archived"] | null | undefined;
}) {
  if (text == null && address == null && archived == null) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1 text-kumo-subtle">
      {(text != null || address != null) && (
        <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {text != null && <span>{text}</span>}
          {address != null && <CodeId>{address}</CodeId>}
        </p>
      )}
      {archived != null && <DoneByLine what="Archived" by={archived} />}
    </div>
  );
}

const NOTHING_PUBLISHED = "Nothing is published yet.";

/** What the page of a project says under its name: its counts, or that nothing is published, and who archived it. Code
 * mode adds the address. */
export function ProjectCountsLine({
  codeMode,
  org,
  address,
  counts,
  archived,
}: {
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly counts: ProjectCounts;
  readonly archived?: ProjectRow["archived"] | null | undefined;
}) {
  return (
    <ProjectLines
      text={counts.videos === 0 ? NOTHING_PUBLISHED : countLine(counts.playlists, counts.videos)}
      address={codeMode ? `${org}/${address}` : null}
      archived={archived}
    />
  );
}

/** A text, with the parts that the search of the home page found. */
function Marked({ text, found }: { readonly text: string; readonly found: FoundParts | null | undefined }) {
  const parts = found?.get(text);
  if (parts == null) return text;
  return parts.map((part, at) =>
    part.found ? (
      <mark key={at} className="rounded-xs bg-kumo-warning/35 text-kumo-default">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/** The link of a tab of a project, as the tab: its word, then its number. The tooltip and a screen reader have `name`. */
function CountLink({
  capabilities,
  link,
  word,
  count,
  name,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly link: PageLink<CloudDecl>;
  readonly word: string;
  readonly count: number;
  readonly name: string;
}) {
  return (
    <Tooltip
      content={name}
      render={
        <InertiaLink
          capabilities={capabilities}
          {...link}
          aria-label={name}
          className={`flex h-9 items-center px-2 no-underline hover:underline ${count === 0 ? "text-kumo-subtle" : "text-kumo-default"}`}
        />
      }
    >
      <WordCount word={word} count={count} />
    </Tooltip>
  );
}

/** The playlists of a project, one row for each, with a line between two rows. Each playlist and each
 * video has the menu of its prompts: they ask an agent for work, so an archived project has none. */
export function PlaylistRows({
  capabilities,
  codeMode,
  org,
  address,
  name,
  playlists,
  archived,
  shown,
  found,
  byId,
  headingLevel,
}: Omit<ProjectRow, "openDrafts" | "openIssues"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  /** The playlists and the videos that show. By default, all. */
  readonly shown?: readonly ShownPlaylist[] | null | undefined;
  /** What the search found in the texts. */
  readonly found?: FoundParts | null | undefined;
  /** The videos that show their id. */
  readonly byId?: ReadonlySet<string> | null | undefined;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  const lost = new Map(playlists.flatMap((one) => one.videos).map((video) => [video.video, video.lostIssues]));
  const project = codeMode ? `${quoted(name)} (address: ${org}/${address})` : quoted(name);
  return (
    <Playlists
      playlists={(shown ?? playlists.map((playlist) => ({ playlist, videos: playlist.videos }))).map(
        ({ playlist, videos }) => ({
          id: `${address}-${String(playlists.indexOf(playlist))}`,
          title: playlist.title,
          total: playlist.videos.length,
          videos: videos.map((video) => ({
            ...videoOfList(video, false),
            number: playlist.videos.indexOf(video) + 1,
          })),
        }),
      )}
      strings={PLAYLIST_STRINGS}
      headingLevel={headingLevel}
      onPlay={(video) => navigate(capabilities, { href: video.href })}
      renderTitle={(title) => <Marked text={title} found={found} />}
      renderNote={(video) => (
        <>
          {byId?.has(video.id) && (
            <CodeId>
              <Marked text={video.id} found={found} />
            </CodeId>
          )}
          <LostIssues count={lost.get(video.id) ?? 0} />
        </>
      )}
      renderMenu={(one, video) => {
        if (archived != null) return null;
        const playlist = `the playlist ${quoted(one.title)}`;
        const all = playlists.find((_, at) => one.id === `${address}-${String(at)}`);
        const last = quoted(all?.videos.at(-1)?.title ?? "");
        return video == null ? (
          <PromptMenu
            capabilities={capabilities}
            name={`the playlist ${one.title}`}
            prompts={PLAYLIST_PROMPTS}
            names={{ project, it: playlist, last }}
          />
        ) : (
          <PromptMenu
            capabilities={capabilities}
            name={`the video ${video.title}`}
            prompts={VIDEO_PROMPTS}
            names={{ project, it: `the video ${quoted(video.title)} of ${playlist}`, last }}
          />
        );
      }}
    />
  );
}

/** A project on a home page: its name, which is the link of its page. Then what a signed-in person has at the right, the
 * playlists, and the button of the page of the project when it has more of them. */
export function ProjectBox({
  capabilities,
  showAddress,
  project: { org, address, name, playlists, archived },
  found,
  more,
  actions,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly showAddress: boolean;
  /** The project, with all its playlists. */
  readonly project: Pick<ProjectRow, "org" | "address" | "name"> & {
    readonly archived?: ProjectRow["archived"] | null | undefined;
    readonly playlists: readonly { readonly videos: readonly unknown[] }[];
  };
  /** What the search found in the texts. */
  readonly found?: FoundParts | null | undefined;
  /** The project has more playlists than the rows. */
  readonly more: boolean;
  readonly actions?: ReactNode | null | undefined;
  /** The rows of the playlists. */
  readonly children: ReactNode;
}) {
  const page = { to: "/{org}/projects/{address}", params: { org, address } } as const;
  const href = capabilities.inertia.href(page);
  const empty = playlists.every((one) => one.videos.length === 0);
  return (
    <LayerCard>
      <div className="flex items-start gap-2 p-6 pr-4 upto640:flex-col upto640:p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="m-0 flex flex-wrap items-center gap-x-3 text-[24px] leading-8 font-bold tracking-tight wrap-anywhere upto640:text-[22px]">
            <InertiaLink
              capabilities={capabilities}
              {...page}
              className="min-w-0 text-kumo-default no-underline hover:underline"
            >
              <Marked text={name} found={found} />
            </InertiaLink>
            {archived != null && (
              <span className="inline-flex tracking-normal">
                <ArchivedBadge />
              </span>
            )}
          </h2>
          <ProjectLines
            text={empty ? NOTHING_PUBLISHED : null}
            address={
              showAddress ? (
                <>
                  {org}/<Marked text={address} found={found} />
                </>
              ) : null
            }
            archived={archived}
          />
        </div>
        {actions}
      </div>
      {playlists.length > 0 && <div className="border-t border-kumo-interact">{children}</div>}
      {more && (
        <div className="border-t border-kumo-interact px-6 py-4 upto640:px-4">
          <LinkButton variant="secondary" href={href} onClick={(event) => follow(capabilities, event, href)}>
            Show all {playlists.length} playlists
          </LinkButton>
        </div>
      )}
    </LayerCard>
  );
}

/** The panel of a project on the home page of a signed-in person: the links of its open drafts and of its open issues,
 * and its playlists. */
export function ProjectPanel({
  capabilities,
  codeMode,
  shown: { project, playlists, more, byAddress, byId },
  found,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly shown: ShownProject;
  readonly found: FoundParts;
}) {
  const { openDrafts, openIssues, ...rest } = project;
  const params = { org: project.org, address: project.address };
  return (
    <ProjectBox
      capabilities={capabilities}
      showAddress={codeMode || byAddress}
      project={project}
      found={found}
      more={more}
      actions={
        <div className="flex flex-none gap-2 upto640:-ml-2">
          <CountLink
            capabilities={capabilities}
            link={{ to: "/{org}/projects/{address}/drafts", params }}
            word="Drafts"
            count={openDrafts}
            name={plural(openDrafts, "open draft", "open drafts")}
          />
          <CountLink
            capabilities={capabilities}
            link={{ to: "/{org}/projects/{address}/issues", params }}
            word="Issues"
            count={openIssues}
            name={plural(openIssues, "open issue", "open issues")}
          />
        </div>
      }
    >
      <PlaylistRows
        capabilities={capabilities}
        codeMode={codeMode}
        {...rest}
        shown={playlists}
        found={found}
        byId={byId}
        headingLevel={3}
      />
    </ProjectBox>
  );
}
