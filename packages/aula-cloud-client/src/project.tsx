// The parts of a project that its panel on the home page and its own page share: the lines under its name, and its
// playlists (`Playlists` of aula-ui).
import type { Capabilities } from "@beff/diy";
import { LayerCard, Tooltip } from "@cloudflare/kumo";
import type { PageLink } from "aula-inertia";
import { InertiaLink, navigate } from "aula-inertia/react";
import { Playlists, type PlaylistStrings, type PlaylistVideo } from "aula-ui/playlist";
import type { ReactNode } from "react";

import { Marked } from "./marked.tsx";
import type { CloudDecl } from "./app.ts";
import type { OrgSectionProject, ProjectCounts, ProjectRow, Video, Visibility, Right } from "./generated/contract.ts";
import { DoneByLine } from "./done-by.tsx";
import type { CalendarCapability, ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { LostIssues } from "./issues.tsx";
import { PageButton } from "./page-button.tsx";
import { PromptMenu } from "./prompt-menu.tsx";
import { playlistPrompts, promptProject, promptVideo, videoPrompts } from "./prompts.ts";
import type { SearchWord, ShownPlaylist, ShownProject } from "./search.ts";
import { CodeId } from "./videos.tsx";
import { VisibilityBadge } from "./visibility.tsx";
import { WordCount } from "./word-count.tsx";
import { counted, countText, durationText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The strings of the lists of playlists. */
export function playlistStrings(strings: CloudStrings): PlaylistStrings {
  const { previousVideos, nextVideos, videos, someVideos, chapters } = strings.project;
  return {
    previousVideos: (playlist) => fill(previousVideos, { playlist }),
    moreVideos: (playlist) => fill(nextVideos, { playlist }),
    videosCount: (count) => counted(videos, count, strings),
    someVideosCount: (count, total) =>
      fill(someVideos, { count: countText(count, strings), videos: counted(videos, total, strings) }),
    chaptersCount: (count) => counted(chapters, count, strings),
  };
}

/** A video, for the lists of aula-ui. Only a page for a person with no sign-in shows its length. */
export const videoOfList = (
  strings: CloudStrings,
  { localId, title, chapters, seconds, link, still }: Video,
  showLength: boolean,
): PlaylistVideo => ({
  localId,
  title,
  chapters,
  length: showLength ? durationText(seconds * 1000, strings) : null,
  href: link,
  still,
});

/** The lines under the name of a project: a text of its videos and its address, then who archived it. None of them: nothing. */
function ProjectLines({
  capabilities,
  strings,
  text,
  address,
  archived,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
  readonly strings: CloudStrings;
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
      {archived != null && <DoneByLine capabilities={capabilities} strings={strings} what="archived" by={archived} />}
    </div>
  );
}

/** What the page of a project says under its name: its counts, or that nothing is published, and who archived it. Code
 * mode adds the address. */
export function ProjectCountsLine({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  counts,
  archived,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
  readonly strings: CloudStrings;
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly counts: ProjectCounts;
  readonly archived?: ProjectRow["archived"] | null | undefined;
}) {
  return (
    <ProjectLines
      capabilities={capabilities}
      strings={strings}
      text={
        counts.videos === 0
          ? strings.project.nothingPublished
          : `${counted(strings.project.playlists, counts.playlists, strings)} · ${counted(strings.project.videos, counts.videos, strings)}`
      }
      address={codeMode ? `${org}/${address}` : null}
      archived={archived}
    />
  );
}

/** The link of a tab of a project, as the tab: its word, then its number. The tooltip and a screen reader have `name`. */
function CountLink({
  capabilities,
  strings,
  link,
  word,
  count,
  name,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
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
      <WordCount strings={strings} word={word} count={count} />
    </Tooltip>
  );
}

/** The playlists of a project, one row for each, with a line between two rows. Each playlist and each
 * video has the menu of its prompts: they ask an agent for work, so only a person who can push has them. */
export function PlaylistRows({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  name,
  playlists,
  rights,
  shown,
  words,
  byLocalId,
  headingLevel,
}: Omit<ProjectRow, "openDrafts" | "openIssues" | "visibility" | "archived"> & {
  readonly rights: readonly Right[];
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly strings: CloudStrings;
  readonly codeMode: boolean;
  /** The playlists and the videos that show. By default, all. */
  readonly shown?: readonly ShownPlaylist[] | null | undefined;
  /** The words of the search. */
  readonly words?: readonly SearchWord[] | null | undefined;
  /** The videos that show their `localId`. */
  readonly byLocalId?: ReadonlySet<string> | null | undefined;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  const lost = new Map(playlists.flatMap((one) => one.videos).map((video) => [video.localId, video.lostIssues]));
  const project = promptProject(strings, name, codeMode ? `${org}/${address}` : null);
  return (
    <Playlists
      playlists={(shown ?? playlists.map((playlist) => ({ playlist, videos: playlist.videos }))).map(
        ({ playlist, videos }) => ({
          id: `${address}-${String(playlists.indexOf(playlist))}`,
          title: playlist.title,
          total: playlist.videos.length,
          videos: videos.map((video) => ({
            ...videoOfList(strings, video, false),
            number: playlist.videos.indexOf(video) + 1,
          })),
        }),
      )}
      strings={playlistStrings(strings)}
      headingLevel={headingLevel}
      onPlay={(video) => navigate(capabilities, { href: video.href })}
      renderTitle={(title) => <Marked text={title} words={words} />}
      renderNote={(video) => (
        <>
          {byLocalId?.has(video.localId) && (
            <CodeId>
              <Marked text={video.localId} words={words} />
            </CodeId>
          )}
          <LostIssues strings={strings} count={lost.get(video.localId) ?? 0} />
        </>
      )}
      renderMenu={(one, video) => {
        if (!rights.includes("push")) return null;
        const all = playlists.find((_, at) => one.id === `${address}-${String(at)}`);
        const last = all?.videos.at(-1)?.title ?? "";
        return video == null ? (
          <PromptMenu
            capabilities={capabilities}
            strings={strings}
            label={fill(strings.prompts.playlist.more, { name: one.title })}
            prompts={playlistPrompts(strings, { project, playlist: one.title, last })}
          />
        ) : (
          <PromptMenu
            capabilities={capabilities}
            strings={strings}
            label={fill(strings.prompts.ofVideo.more, { name: video.title })}
            prompts={videoPrompts(strings, { project, it: promptVideo(strings, video.title, { playlist: one.title }) })}
          />
        );
      }}
    />
  );
}

/** Some projects of an organization on the page `/`, one row for each, with its first videos. The name of a project is the link of
 * its page. */
export function ProjectRows({
  capabilities,
  strings,
  org,
  projects,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  readonly org: string;
  readonly projects: readonly OrgSectionProject[];
}) {
  const rows = playlistStrings(strings);
  return (
    <Playlists
      playlists={projects.map(({ address, name, videos, videoCount }) => ({
        id: `${org}-${address}`,
        title: name,
        href: capabilities.inertia.href({ to: "/{org}/projects/{address}", params: { org, address } }),
        total: videoCount,
        videos: videos.map((video) => videoOfList(strings, video, false)),
      }))}
      strings={{
        ...rows,
        videosCount: (count) => (count === 0 ? strings.project.nothingPublished : rows.videosCount(count)),
      }}
      headingLevel={3}
      numbered={false}
      onPlay={({ href }) => navigate(capabilities, { href })}
      onPlaylist={({ href }) => {
        if (href != null) navigate(capabilities, { href });
      }}
    />
  );
}

/** A project on a home page: its name, which is the link of its page. Then what a signed-in person has at the right, the
 * playlists, and the button of the page of the project when it has more of them. */
export function ProjectBox({
  capabilities,
  strings,
  showAddress,
  project: { org, address, name, visibility, playlists, archived },
  words,
  more,
  actions,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly strings: CloudStrings;
  readonly showAddress: boolean;
  /** The project, with all its playlists. */
  readonly project: Pick<ProjectRow, "org" | "address" | "name"> & {
    /** Null: the person is not a member, who does not see it. */
    readonly visibility?: Visibility | null | undefined;
    readonly archived?: ProjectRow["archived"] | null | undefined;
    readonly playlists: readonly { readonly videos: readonly unknown[] }[];
  };
  /** The words of the search. */
  readonly words?: readonly SearchWord[] | null | undefined;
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
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="m-0 flex flex-wrap items-center gap-x-3 text-[24px] leading-8 font-bold tracking-tight wrap-anywhere upto640:text-[22px]">
              <InertiaLink
                capabilities={capabilities}
                {...page}
                className="min-w-0 text-kumo-default no-underline hover:underline"
              >
                <Marked text={name} words={words} />
              </InertiaLink>
            </h2>
            {visibility != null && archived == null && <VisibilityBadge strings={strings} visibility={visibility} />}
          </div>
          <ProjectLines
            capabilities={capabilities}
            strings={strings}
            text={empty ? strings.project.nothingPublished : null}
            address={
              showAddress ? (
                <>
                  {org}/<Marked text={address} words={words} />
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
          <PageButton capabilities={capabilities} variant="secondary" href={href}>
            {fill(strings.project.allPlaylists, { count: countText(playlists.length, strings) })}
          </PageButton>
        </div>
      )}
    </LayerCard>
  );
}

/** The panel of a project on the home page of a signed-in person: the links of its open drafts and of its open issues,
 * and its playlists. */
export function ProjectPanel({
  capabilities,
  strings,
  codeMode,
  rights,
  shown: { project, playlists, more, byAddress, byLocalId },
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | CalendarCapability>;
  readonly strings: CloudStrings;
  readonly codeMode: boolean;
  readonly rights: readonly Right[];
  readonly shown: ShownProject;
  readonly words: readonly SearchWord[];
}) {
  const { openDrafts, openIssues, visibility: _, ...rest } = project;
  const params = { org: project.org, address: project.address };
  return (
    <ProjectBox
      capabilities={capabilities}
      strings={strings}
      showAddress={codeMode || byAddress}
      project={project}
      words={words}
      more={more}
      actions={
        <div className="flex flex-none gap-2 upto640:-ml-2">
          <CountLink
            capabilities={capabilities}
            strings={strings}
            link={{ to: "/{org}/projects/{address}/drafts", params }}
            word={strings.project.drafts}
            count={openDrafts}
            name={counted(strings.project.openDrafts, openDrafts, strings)}
          />
          <CountLink
            capabilities={capabilities}
            strings={strings}
            link={{ to: "/{org}/projects/{address}/issues", params }}
            word={strings.project.issues}
            count={openIssues}
            name={counted(strings.project.openIssues, openIssues, strings)}
          />
        </div>
      }
    >
      <PlaylistRows
        capabilities={capabilities}
        strings={strings}
        codeMode={codeMode}
        {...rest}
        rights={rights}
        shown={playlists}
        words={words}
        byLocalId={byLocalId}
        headingLevel={3}
      />
    </ProjectBox>
  );
}
