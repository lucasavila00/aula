// The pages of the web app: each shows the props that its route of the Worker gives
// (src/web.ts). The git views are Cloudflare's Kumo block (kumo/artifacts/, copied in by
// `npx @cloudflare/kumo add Artifacts`) and the hooks of @cloudflare/artifacts, which read the
// handler of the Worker at /api/artifacts/. The videos play in the player of their aula version,
// at their links, in frames.
import { Badge, Banner, Breadcrumbs, Button, Empty, Input, Loader, Table, Text } from "@cloudflare/kumo";
import { ArtifactsProvider, useArtifactsLoaders, useCompareBranches } from "@cloudflare/artifacts/react";
import { Link, type ResolvedComponent, router } from "@inertiajs/react";
import type { FormEvent, ReactNode } from "react";

import { Artifacts, ArtifactsDiffBrowser } from "./kumo/artifacts/artifacts.tsx";

/** The namespace of the binding ARTIFACTS, as the handler of the Worker names it. */
const NAMESPACE = "default";

type Check =
  | { readonly state: "building" }
  | { readonly state: "passed" }
  | { readonly state: "failed"; readonly errors: string };

/** A video of a build: its folder, the title and the description of its bundle, and its link. */
interface Video {
  readonly video: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly link: string;
}

/** A repository on the home page: the videos of the build of its main. */
interface RepositoryRow {
  readonly root: string;
  readonly videos: readonly Video[];
}

const repositoryUrl = (root: string): string => `/repositories/${root}`;
const branchUrl = (root: string, branch: string): string =>
  `/repositories/${root}/branches/${branch.split("/").map(encodeURIComponent).join("/")}`;

/** The name of a video: its folder, or the root's name for a root of one video. */
const videoName = (root: string, video: string): string => (video === "" ? root : video);

function Shell({ trail, children }: { trail: readonly (readonly [string, string])[]; children: ReactNode }) {
  const last = trail.at(-1);
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      <Breadcrumbs>
        {trail.slice(0, -1).flatMap(([label, href]) => [
          <Breadcrumbs.Link key={href} href={href}>
            {label}
          </Breadcrumbs.Link>,
          <Breadcrumbs.Separator key={`${href}/`} />,
        ])}
        {last != null && <Breadcrumbs.Current>{last[0]}</Breadcrumbs.Current>}
      </Breadcrumbs>
      {children}
    </main>
  );
}

function CheckBadge({ check }: { check: Check }) {
  if (check.state === "passed") return <Badge variant="success">check passed</Badge>;
  if (check.state === "failed") return <Badge variant="error">check failed</Badge>;
  return <Badge variant="warning">building</Badge>;
}

/** A video in the player of its aula version, at its link. */
function Player({ title, link }: { title: string; link: string }) {
  return (
    <iframe
      title={title}
      src={link}
      // The link redirects to the media origin: `*`, as the default allowlist is the origin of
      // the link.
      allow="cross-origin-isolated *; autoplay *; fullscreen *"
      className="w-full rounded-lg border border-kumo-hairline"
      style={{ height: 480 }}
    />
  );
}

/** Creates the repository of the name in the form. */
function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  router.post("/repositories", { name: typeof name === "string" ? name : "" });
}

function Videos({
  repositories,
  errors,
}: {
  repositories: readonly RepositoryRow[];
  errors: { name?: string | null | undefined };
}) {
  return (
    <Shell trail={[["Videos", "/"]]}>
      <Text variant="heading" size="lg">
        Videos
      </Text>
      <form onSubmit={create} className="flex items-end gap-2">
        <Input name="name" label="New repository" {...(errors.name == null ? {} : { error: errors.name })} />
        <Button type="submit" variant="primary">
          Create
        </Button>
      </form>
      {repositories.length === 0 ? (
        <Empty
          title="No repository yet"
          description="An agent makes one with the MCP tool remote, or create one here."
        />
      ) : (
        repositories.map(({ root, videos }) => (
          <section key={root} aria-label={root} className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <Text variant="heading">
                <Link href={repositoryUrl(root)}>{root}</Link>
              </Text>
              <Link href={`${repositoryUrl(root)}/branches`} className="ml-auto">
                Branches
              </Link>
              <Button
                variant="secondary-destructive"
                size="sm"
                aria-label={`Delete ${root}`}
                onClick={() => router.delete(repositoryUrl(root))}
              >
                Delete
              </Button>
            </div>
            {videos.length === 0 ? (
              <Text variant="secondary">No published video</Text>
            ) : (
              <Table>
                <Table.Body>
                  {videos.map(({ video, title, description, link }) => (
                    <Table.Row key={video}>
                      <Table.Cell>
                        <a href={link}>{title}</a>
                      </Table.Cell>
                      <Table.Cell>
                        <Text variant="secondary">{description}</Text>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            )}
          </section>
        ))
      )}
    </Shell>
  );
}

/** The Kumo block on a repository, at `ref`: its files, its history and its commits. */
function RepositoryBlock({ root, at }: { root: string; at: string }) {
  const loaders = useArtifactsLoaders();
  return <Artifacts {...loaders} namespace={NAMESPACE} defaultLocation={{ repo: root, ref: at }} />;
}

function Repository({
  root,
  main,
  check,
  videos,
}: {
  root: string;
  main: string | null | undefined;
  check: Check | null | undefined;
  videos: readonly Video[];
}) {
  return (
    <Shell
      trail={[
        ["Videos", "/"],
        [root, repositoryUrl(root)],
      ]}
    >
      <div className="flex items-center gap-3">
        <Text variant="heading" size="lg">
          {root}: main
        </Text>
        {main != null && <Text variant="mono-secondary">{main.slice(0, 7)}</Text>}
        {check != null && <CheckBadge check={check} />}
        <Link href={`${repositoryUrl(root)}/branches`}>Branches</Link>
        <Button
          variant="secondary-destructive"
          size="sm"
          className="ml-auto"
          onClick={() => router.delete(repositoryUrl(root))}
        >
          Delete repository
        </Button>
      </div>
      {main == null ? (
        <Empty title="main has no commit yet" description="An agent pushes a branch; Publish on its page makes main." />
      ) : (
        <>
          {videos.map(({ video, title, link }) => (
            <section key={video} aria-label={`Video ${videoName(root, video)}`} className="flex flex-col gap-2">
              <Text variant="heading">{title}</Text>
              <Player title={`${videoName(root, video)} on main`} link={link} />
            </section>
          ))}
          <ArtifactsProvider baseUrl="/api/artifacts" namespace={NAMESPACE}>
            <div style={{ height: 640 }}>
              <RepositoryBlock root={root} at="main" />
            </div>
          </ArtifactsProvider>
        </>
      )}
    </Shell>
  );
}

interface BranchRow {
  readonly name: string;
  readonly commit: string;
  readonly message: string;
  readonly author: string;
  readonly time: string;
  readonly check: Check;
}

/** A time of git (ISO 8601, UTC) as `2026-12-18 14:05 UTC`. */
const shortTime = (time: string): string => `${time.slice(0, 16).replace("T", " ")} UTC`;

function Branches({ root, branches }: { root: string; branches: readonly BranchRow[] }) {
  return (
    <Shell
      trail={[
        ["Videos", "/"],
        [root, repositoryUrl(root)],
        ["Branches", `${repositoryUrl(root)}/branches`],
      ]}
    >
      <Text variant="heading" size="lg">
        Branches of {root}
      </Text>
      {branches.length === 0 ? (
        <Empty title="No open branch" description="An agent pushes its work to a branch." />
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>Branch</Table.Head>
              <Table.Head>Last commit</Table.Head>
              <Table.Head>Author</Table.Head>
              <Table.Head>Time</Table.Head>
              <Table.Head>Check</Table.Head>
              <Table.Head />
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {branches.map((branch) => (
              <Table.Row key={branch.name}>
                <Table.Cell>
                  <Link href={branchUrl(root, branch.name)}>{branch.name}</Link>
                </Table.Cell>
                <Table.Cell>
                  <Text variant="mono-secondary">{branch.commit.slice(0, 7)}</Text> {branch.message}
                </Table.Cell>
                <Table.Cell>{branch.author}</Table.Cell>
                <Table.Cell>{shortTime(branch.time)}</Table.Cell>
                <Table.Cell>
                  <CheckBadge check={branch.check} />
                </Table.Cell>
                <Table.Cell className="text-right">
                  <Button
                    variant="secondary-destructive"
                    size="sm"
                    aria-label={`Delete ${branch.name}`}
                    onClick={() => router.delete(branchUrl(root, branch.name))}
                  >
                    Delete
                  </Button>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
    </Shell>
  );
}

/** The code diff of a branch against main, from the merge base, as a pull request shows it. */
function BranchDiff({ root, head }: { root: string; head: string }) {
  const compare = useCompareBranches({ repo: root, base: "main", head });
  if (compare.data == null) {
    return compare.error == null ? <Loader /> : <Banner variant="error" description={compare.error.message} />;
  }
  return (
    <div className="@container/artifacts flex flex-col">
      <ArtifactsDiffBrowser
        files={compare.data.files}
        stats={compare.data.stats}
        truncated={compare.data.truncated}
        omittedFiles={compare.data.omittedFiles}
      />
    </div>
  );
}

interface BranchVideo extends Video {
  /** The link of the same video on main, when main has it. */
  readonly main: string | null | undefined;
}

function Branch({
  root,
  branch,
  commit,
  main,
  check,
  videos,
  refused,
}: {
  root: string;
  branch: string;
  commit: string;
  main: string | null | undefined;
  check: Check;
  videos: readonly BranchVideo[];
  refused: string | null | undefined;
}) {
  return (
    <Shell
      trail={[
        ["Videos", "/"],
        [root, repositoryUrl(root)],
        ["Branches", `${repositoryUrl(root)}/branches`],
        [branch, branchUrl(root, branch)],
      ]}
    >
      <div className="flex items-center gap-3">
        <Text variant="heading" size="lg">
          {branch}
        </Text>
        <Text variant="mono-secondary">{commit.slice(0, 7)}</Text>
        <CheckBadge check={check} />
        <Button
          variant="primary"
          className="ml-auto"
          disabled={check.state !== "passed"}
          onClick={() => router.post(branchUrl(root, branch), { commit })}
        >
          Publish
        </Button>
      </div>
      {refused != null && <Banner variant="error" title="Publish refused" description={refused} />}
      {check.state === "failed" && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{check.errors}</pre>
      )}
      {videos.map((video) => (
        <section key={video.video} aria-label={`Video ${videoName(root, video.video)}`} className="flex flex-col gap-2">
          <Text variant="heading">{video.title}</Text>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <Text variant="secondary">This branch</Text>
              <Player title={`${videoName(root, video.video)} on ${branch}`} link={video.link} />
            </div>
            <div className="flex flex-col gap-1">
              <Text variant="secondary">main</Text>
              {video.main == null ? (
                <Empty title="Not on main" description="Publish adds this video to main." />
              ) : (
                <Player title={`${videoName(root, video.video)} on main`} link={video.main} />
              )}
            </div>
          </div>
        </section>
      ))}
      <section aria-label="Code diff" className="flex flex-col gap-2">
        <Text variant="heading">Code diff against main</Text>
        {main == null ? (
          <Empty title="main has no commit yet" description="Publish makes main." />
        ) : (
          <ArtifactsProvider baseUrl="/api/artifacts" namespace={NAMESPACE}>
            <BranchDiff root={root} head={commit} />
          </ArtifactsProvider>
        )}
      </section>
    </Shell>
  );
}

/** The component of each page, by the name that the Worker gives. */
export const pages: Readonly<Record<string, ResolvedComponent>> = {
  Videos,
  Repository,
  Branches,
  Branch,
};
