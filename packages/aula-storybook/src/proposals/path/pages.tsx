// The pages of the mock of the way up (#2653), as one system: the bar has the level above
// (level-bar.tsx), the head has the page (level-head.tsx), then its tabs and its content. The
// content is that of the app: its own components, with the same props.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu, Table, Text } from "@cloudflare/kumo";
import { type Changes, dayTime, plural, type RepositoryRow, videoChangesLine } from "aula-cloud-core";
import { Link } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";
import { SURFACE } from "aula-ui/surface";
import { type ReactNode, useState } from "react";

import type { CloudAppCapability, CloudInertiaCapability } from "../../../../aula-cloud-client/src/capabilities.ts";
import { VideoChanges, VideoChapterChanges } from "../../../../aula-cloud-client/src/changes.tsx";
import { pageLink, visitHref } from "../../../../aula-cloud-client/src/links.ts";
import { Branch } from "../../../../aula-cloud-client/src/pages.tsx";
import { PlaylistRows, ProjectCounts, ProjectMenu, ProjectPanel } from "../../../../aula-cloud-client/src/project.tsx";
import { VideoList } from "../../../../aula-cloud-client/src/videos.tsx";
import { codeMode } from "../../happy-path/data.ts";
import {
  draftHref,
  draftsHref,
  historyHref,
  type MockDiff,
  type MockDraft,
  type MockProject,
  type MockVersion,
  type MockVideo,
  type PlayerPicture,
  projectHref,
  versionHref,
} from "./data.ts";
import { DraftBadge } from "./draft-badge.tsx";
import { LevelBar, type UpLevel } from "./level-bar.tsx";
import { LevelHead, LevelTabs } from "./level-head.tsx";

const LINK = "text-kumo-link hover:underline";
const FACTS = "m-0 flex flex-wrap items-center gap-x-2 text-kumo-subtle";

/** A page of the app: the bar with the level above, then the column of the page. */
function Page({
  capabilities,
  up,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly up?: UpLevel | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-page-canvas font-app text-[14px] leading-5 text-kumo-default">
      <LevelBar capabilities={capabilities} up={up} />
      <main className="mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5">
        {children}
      </main>
    </div>
  );
}

export function HomePage({
  capabilities,
  projects,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly projects: readonly RepositoryRow[];
}) {
  return (
    <Page capabilities={capabilities}>
      <PageHeader title="Projects">
        <Button variant="primary" size="lg">
          New project
        </Button>
      </PageHeader>
      {projects.map((project) => (
        <ProjectPanel key={project.repository} capabilities={capabilities} codeMode={false} {...project} />
      ))}
    </Page>
  );
}

export type ProjectTab = "videos" | "drafts" | "history";

/** The page of a project. Its three tabs have the same head: the name of the project. */
export function ProjectPage({
  capabilities,
  project,
  tab,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly project: MockProject;
  readonly tab: ProjectTab;
}) {
  const { row, draftRows, versionRows } = project;
  const { repository, name, series } = row;
  return (
    <Page capabilities={capabilities} up={{ type: "Projects", href: "/" }}>
      <LevelHead type="Project" title={name} below={<ProjectCounts codeMode={false} {...row} />}>
        <ProjectMenu capabilities={capabilities} repository={repository} name={name} />
      </LevelHead>
      <LevelTabs
        capabilities={capabilities}
        label="Project tabs"
        value={tab}
        tabs={[
          { id: "videos", label: "Videos", href: projectHref(repository) },
          { id: "drafts", label: "Drafts", href: draftsHref(repository) },
          { id: "history", label: "History", href: historyHref(repository) },
        ]}
      />
      {tab === "videos" && series.length > 0 && (
        <div className={`overflow-hidden rounded-xl ${SURFACE}`}>
          <PlaylistRows capabilities={capabilities} {...row} headingLevel={2} />
        </div>
      )}
      {tab === "drafts" && (
        <div className={`overflow-hidden rounded-lg ${SURFACE}`}>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.Head>Draft</Table.Head>
                <Table.Head>Updated</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {draftRows.map((draft) => (
                <Table.Row
                  key={draft.branch}
                  className="cursor-pointer hover:bg-kumo-tint"
                  onClick={() => visitHref(capabilities, draftHref(repository, draft.branch))}
                >
                  <Table.Cell>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Link
                        capabilities={capabilities}
                        {...pageLink(draftHref(repository, draft.branch))}
                        className="font-medium text-kumo-strong"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {draft.name}
                      </Link>
                      <DraftBadge state={draft.state} />
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    <span className="whitespace-nowrap">{draft.updated}</span>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        </div>
      )}
      {tab === "history" && versionRows.length > 0 && (
        <ol className={`flex flex-col overflow-hidden rounded-lg ${SURFACE}`}>
          {versionRows.map((version) => (
            <li key={version.number} className="border-b border-kumo-hairline last:border-b-0">
              <Link
                capabilities={capabilities}
                {...pageLink(versionHref(repository, version.number))}
                className="flex flex-col gap-1 px-4 py-3 hover:bg-kumo-tint"
              >
                <span className="font-medium text-kumo-strong">Version {version.number}</span>
                <span className="text-kumo-subtle">
                  {version.publishedBy} published it · {dayTime(version.date)} · from the draft{" "}
                  <span className="text-kumo-default">{version.title}</span>
                </span>
                <span>{version.number === 1 ? "The first version." : version.summary}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Page>
  );
}

/** The two tabs of a draft and of a version, with their content. The changes of a first version have
 * no version to compare with: their title says so, and not "Changes from nothing". */
function Review({
  capabilities,
  label,
  from,
  changes,
  current,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly label: string;
  /** The version that the changes are from, or null for a first version. */
  readonly from: string | null | undefined;
  readonly changes: Changes | null | undefined;
  readonly current: MockDraft["current"];
}) {
  const [view, setView] = useState<"changes" | "videos">("changes");
  const content = (
    <VideoChanges
      capabilities={capabilities}
      changes={changes}
      check={{ state: "passed" }}
      codeMode={false}
      base={from}
    />
  );
  return (
    <div className="flex flex-col gap-4">
      <LevelTabs
        capabilities={capabilities}
        label={label}
        value={view}
        onValue={setView}
        tabs={[
          { id: "changes", label: "Changes" },
          { id: "videos", label: "Videos" },
        ]}
      />
      {view === "videos" ? (
        <VideoList capabilities={capabilities} current={current} codeMode={false} build={false} />
      ) : from == null ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Text variant="heading">The first version</Text>
            <p className="m-0">{plural(changes?.videos.length ?? 0, "video", "videos")}</p>
          </div>
          {/* The list of the app, without its own title and its line. */}
          <div className="[&>section>div]:hidden">{content}</div>
        </div>
      ) : (
        content
      )}
    </div>
  );
}

/** The actions of a draft: Publish is the one large button, and the menu has Rename and Close. */
function DraftActions({
  capabilities,
  draft: { repository, branch, commit, name, state },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: MockDraft;
}) {
  return (
    <div className="flex items-center gap-2">
      {state !== "published" && (
        <Button
          variant="primary"
          size="lg"
          onClick={() =>
            void capabilities.inertia.post("/actions/draft/publish", { repository, branch, commit, base: "none" })
          }
        >
          Publish
        </Button>
      )}
      {/* A menu is for two actions or more: a draft that is not open has only Rename. */}
      {state === "open" ? (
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
            <DropdownMenu.Item
              variant="danger"
              onClick={() => void capabilities.inertia.post("/actions/draft/close", { repository, branch, commit })}
            >
              Close
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu>
      ) : (
        <Button variant="secondary" size="lg">
          Rename
        </Button>
      )}
    </div>
  );
}

/** The page of a draft. A published draft has the link of its version in its badge. */
export function DraftPage({
  capabilities,
  project,
  draft,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly project: MockProject;
  readonly draft: MockDraft;
}) {
  const { repository, name, state, version } = draft;
  return (
    <Page capabilities={capabilities} up={{ type: "Project", name: project.row.name, href: draftsHref(repository) }}>
      <LevelHead
        type={
          <>
            Draft{" "}
            <DraftBadge state={state}>
              {version == null ? null : (
                <>
                  Published as{" "}
                  <Link capabilities={capabilities} {...pageLink(versionHref(repository, version))} className={LINK}>
                    version {version}
                  </Link>
                </>
              )}
            </DraftBadge>
          </>
        }
        title={name}
        stacked
        below={
          <p className={FACTS}>
            <span>{draft.author}</span>
            <span aria-hidden="true">·</span>
            <span>{dayTime(draft.time)}</span>
          </p>
        }
      >
        <DraftActions capabilities={capabilities} draft={draft} />
      </LevelHead>
      <Review
        capabilities={capabilities}
        label="Draft views"
        from={draft.changesFrom === "nothing" ? null : draft.changesFrom}
        changes={draft.changes}
        current={draft.current}
      />
    </Page>
  );
}

/** The page of a version. Its title is only its number: the name of its draft is in the line below. */
export function VersionPage({
  capabilities,
  project,
  version: { repository, version, draftName, changes, current },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly project: MockProject;
  readonly version: MockVersion;
}) {
  return (
    <Page capabilities={capabilities} up={{ type: "Project", name: project.row.name, href: historyHref(repository) }}>
      <LevelHead
        title={`Version ${String(version.number)}`}
        below={
          <p className={FACTS}>
            <span>{version.publishedBy} published it</span>
            <span aria-hidden="true">·</span>
            <span>{dayTime(version.date)}</span>
            <span aria-hidden="true">·</span>
            <span>
              from the draft{" "}
              <Link capabilities={capabilities} {...pageLink(draftHref(repository, version.draft))} className={LINK}>
                {draftName}
              </Link>
            </span>
          </p>
        }
      />
      <Review
        capabilities={capabilities}
        label="Version views"
        from={version.number === 1 ? null : `version ${String(version.number - 1)}`}
        changes={changes}
        current={current}
      />
    </Page>
  );
}

/** The page of the changes of one video, of a draft or of a version: its head has the link to it. */
export function DiffPage({
  capabilities,
  project,
  diff: { video, from, draft, version },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly project: MockProject;
  readonly diff: MockDiff;
}) {
  const { repository, name } = project.row;
  const { link } = video;
  return (
    <Page
      capabilities={capabilities}
      up={{ type: "Project", name, href: draft == null ? historyHref(repository) : draftsHref(repository) }}
    >
      <LevelHead
        type="Changes of a video"
        title={video.title}
        stacked
        below={
          <p className={FACTS}>
            {draft != null && (
              <span>
                from the draft{" "}
                <Link capabilities={capabilities} {...pageLink(draftHref(repository, draft.branch))} className={LINK}>
                  {draft.name}
                </Link>
              </span>
            )}
            {version != null && (
              <span>
                in{" "}
                <Link
                  capabilities={capabilities}
                  {...pageLink(versionHref(repository, version.version.number))}
                  className={LINK}
                >
                  version {version.version.number}
                </Link>
              </span>
            )}
          </p>
        }
      >
        {link != null && (
          <Button variant="secondary" size="lg" onClick={() => visitHref(capabilities, link)}>
            Watch
          </Button>
        )}
      </LevelHead>
      <section aria-label="Changes" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Text variant="heading">{from == null ? "The first version" : `Changes from ${from}`}</Text>
          <p className="m-0">
            {from == null ? plural(video.chapters.length, "chapter", "chapters") : videoChangesLine(video)}
          </p>
        </div>
        <div className={`rounded-lg px-4 pt-3 pb-1 ${SURFACE}`}>
          <VideoChapterChanges capabilities={capabilities} video={video} codeMode={false} many={false} />
        </div>
      </section>
    </Page>
  );
}

/** The page of a draft with code mode on: the same bar and the same head, with the ids. The rest is
 * the page of the app, without its own bar and its own head. */
export function CodeDraftPage({
  capabilities,
  project,
  draft,
}: {
  readonly capabilities: Capabilities<CloudAppCapability>;
  readonly project: MockProject;
  readonly draft: MockDraft;
}) {
  const { repository, branch, commit, name, state } = draft;
  const bar = {
    ...codeMode.bar,
    path: [{ kind: "project" as const, name: project.row.name, href: projectHref(repository) }],
  };
  return (
    <Page capabilities={capabilities} up={{ type: "Project", name: project.row.name, href: draftsHref(repository) }}>
      <LevelHead
        type={
          <>
            Draft <DraftBadge state={state} />
          </>
        }
        title={name}
        stacked
        below={
          <p className={FACTS}>
            <span className="font-mono text-[13px]">{branch}</span>
            <span aria-hidden="true">·</span>
            <span>{draft.author}</span>
            <span aria-hidden="true">·</span>
            <span>{dayTime(draft.time)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[13px]">{commit.slice(0, 7)}</span>
          </p>
        }
      >
        <DraftActions capabilities={capabilities} draft={draft} />
      </LevelHead>
      <div className="[&_.aula-top-bar]:hidden [&_main]:p-0 [&_main>div>div:first-child]:hidden">
        <Branch capabilities={capabilities} {...draft} bar={bar} />
      </div>
    </Page>
  );
}

/** The page of a video. The level above it is the project. On a video of a draft the bar also says
 * so, and has the way to the draft. The player is a still picture. */
export function VideoPage({
  capabilities,
  project,
  video: { title, picture, dark, draft },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly project: MockProject;
  readonly video: MockVideo;
}) {
  const { repository, name } = project.row;
  return (
    <div className="flex h-dvh flex-col bg-page-canvas">
      <LevelBar
        capabilities={capabilities}
        up={{ type: "Project", name, href: draft == null ? projectHref(repository) : draftsHref(repository) }}
        draft={draft == null ? null : { href: draftHref(repository, draft.branch), state: draft.state }}
        full
      />
      <main className="min-h-0 flex-1 overflow-hidden">
        <Still title={title} picture={picture} className="in-data-[mode=dark]:hidden" />
        <Still title={title} picture={dark} className="hidden in-data-[mode=dark]:block" />
      </main>
    </div>
  );
}

function Still({
  title,
  picture,
  className,
}: {
  readonly title: string;
  readonly picture: PlayerPicture;
  readonly className: string;
}) {
  return (
    <picture className={className}>
      <source media="(max-width: 640px)" srcSet={picture.phone} />
      <source media="(min-width: 1360px)" srcSet={picture.wide} />
      <img src={picture.desktop} alt={`The player of ${title}`} className="block w-full" />
    </picture>
  );
}
