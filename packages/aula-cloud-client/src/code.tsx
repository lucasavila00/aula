// The code of a project: the browser of the files and of the commits (Cloudflare's Kumo block, kumo/artifacts/), and
// the changed files between two commits. The props of the page have the data. The block reads it with functions that
// give a promise: here, the props of the page, or the answer of an action for the tab Commits.

import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { type PostOptions, navigate } from "aula-inertia/react";
import { useState } from "react";

import { cloudApp } from "./app.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ChangedFile, CodeChanges, CodeCommit, CodeLocation, CodeProps } from "./generated/contract.ts";
import { ArtifactsProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";
import type {
  ArtifactsCommit,
  ArtifactsDiffFile,
  ArtifactsFile,
} from "./kumo/artifacts/artifacts-types.ts";
import {
  ArtifactsDiffBrowser,
  ArtifactsLayout,
  type ArtifactsLoaders,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { pageLink } from "./links.ts";
import { codeUrl } from "./page-texts.ts";

/** A changed file as the block takes it. */
function diffFile({ path, oldPath, status, oldMode, newMode, diff }: ChangedFile): ArtifactsDiffFile {
  const file = { path, ...(oldPath == null ? {} : { oldPath }), status, oldMode, newMode };
  if (diff.kind !== "text")
    return { ...file, kind: diff.kind === "binary" ? "binary" : "too_large", additions: 0, deletions: 0, patch: "" };
  const { kind, additions, deletions, patch } = diff;
  return { ...file, kind, additions, deletions, patch, oldFile: { contents: diff.old }, newFile: { contents: diff.new } };
}

/** The changed files, and their counts, as the block takes them. */
function diffOf({ files, omitted }: CodeChanges) {
  const shown = files.map(diffFile);
  const sum = (count: (file: ArtifactsDiffFile) => number) => shown.reduce((all, file) => all + count(file), 0);
  return {
    files: shown,
    stats: {
      filesChanged: shown.length,
      additions: sum((file) => file.additions),
      deletions: sum((file) => file.deletions),
    },
    truncated: omitted > 0,
    omittedFiles: omitted,
  };
}

/** The changed files between two commits, with their lines. */
export function CodeDiff({ changes }: { readonly changes: CodeChanges }) {
  return (
    <div className="@container/artifacts flex flex-col">
      <ArtifactsDiffBrowser {...diffOf(changes)} />
    </div>
  );
}

/** A commit as the block takes it. */
const commitOf = ({ hash, message, author, time, parents }: CodeCommit): ArtifactsCommit => ({
  hash,
  message,
  author: { name: author, email: author },
  parents,
  committedAt: time,
});

/** The data of the page that the block reads. */
type CodeData = Pick<CodeProps, "branches" | "tree" | "file"> & { readonly location: CodeLocation };

/** An error with a `code` that the block knows. */
const refusal = (code: string, message: string): Error => Object.assign(new Error(message), { code });

/** What the block shows of the file at `path`. */
function fileOf({ location, tree, file }: CodeData, path: string): ArtifactsFile {
  if (tree == null) throw noRef(location);
  if (file == null || file.kind === "missing") throw refusal("NOT_FOUND", "There is no such file.");
  if (file.kind === "folder") throw refusal("IS_DIRECTORY", `${path} is a folder.`);
  if (file.kind === "tooLarge") throw Object.assign(new Error("The file has more than 4 MiB."), { status: 413 });
  const { size, url } = file;
  if (file.kind === "binary") return { path, file: { contents: "" }, isBinary: true, size, url };
  return { path, file: { contents: file.text }, isBinary: false, size, url };
}

const noRef = ({ ref, repo }: CodeLocation): Error => refusal("REF_NOT_FOUND", `Ref "${ref}" not found in "${repo}"`);

/** The functions that the block reads the data with. `link` is that of the page. */
function loadersOf(
  capabilities: Capabilities<CloudInertiaCapability>,
  link: string,
  data: CodeData,
): Omit<ArtifactsLoaders, "repos"> {
  const { location, branches, tree } = data;
  /** The props of the page after an action. */
  const after = async (post: (options: PostOptions) => Promise<void>, only: keyof CodeProps): Promise<CodeProps> => {
    let props: CodeProps | null | undefined;
    await post({
      only: [only],
      preserveScroll: true,
      preserveState: true,
      // The block shows the error, with a button to try again.
      onHttpException: () => false,
      onNetworkError: () => false,
      onSuccess: (page) => {
        props = cloudApp.decl.components.Code.parse(page.props);
      },
    });
    if (props == null) throw new Error("The server did not answer.");
    return props;
  };
  const commit = async ({ hash }: { readonly hash: string }) => {
    const post = (options: PostOptions) =>
      capabilities.inertia.post("/actions/code/commit", { link, commit: hash }, options);
    const found = (await after(post, "commit")).commit;
    if (found == null) throw refusal("NOT_FOUND", "There is no such commit.");
    const [parent] = found.commit.parents;
    return {
      commit: commitOf(found.commit),
      parent: parent == null ? null : { hash: parent },
      ...diffOf(found.changes),
    };
  };
  return {
    repo: async () => ({ name: location.repo }),
    refs: async () => ({
      defaultBranch: branches.some(({ name }) => name === "main") ? "main" : null,
      branches: branches.map((branch) => ({ name: branch.name, hash: branch.commit })),
      tags: [],
    }),
    paths: async () => {
      if (tree == null) throw noRef(location);
      return tree.paths;
    },
    tree: async () => {
      if (tree == null) throw noRef(location);
      if (tree.folder == null) throw refusal("NOT_FOUND", "There is no such folder.");
      return tree.folder.map(({ name, kind }) => ({ name, type: kind }));
    },
    file: async ({ path }) => fileOf(data, path),
    commits: async ({ ref, offset }) => {
      const post = (options: PostOptions) =>
        capabilities.inertia.post("/actions/code/commits", { link, at: ref, offset }, options);
      const page = (await after(post, "commits")).commits;
      return { items: page?.items.map(commitOf) ?? [], hasMore: page?.more ?? false };
    },
    commitDiff: commit,
  };
}

/** The tab of the code browser, and the open commit of the commits tab: a state of the page in the
 * browser (ADR 48). */
interface CodeView {
  readonly tab: "files" | "commits";
  readonly commit?: string | null | undefined;
}

/** The place of a page as the block takes it: a missing field is left out. */
function blockLocation(location: CodeLocation, view: CodeView): ArtifactsRepoLocation {
  if (view.tab === "commits") {
    return {
      repo: location.repo,
      ref: location.ref,
      tab: "commits",
      ...(view.commit == null ? {} : { commit: view.commit }),
    };
  }
  return {
    repo: location.repo,
    ref: location.ref,
    ...(location.path == null ? {} : { path: location.path }),
    ...(location.file == null ? {} : { file: location.file }),
  };
}

/** The code browser of a project, at the ref and the path of the URL of the page. The tab and the open commit are its
 * state. */
export function CodeBrowser({
  capabilities,
  address,
  data,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly data: CodeData;
}) {
  const { url } = usePage();
  const [view, setView] = useState<CodeView>({ tab: "files" });
  const { location } = data;
  const props: ArtifactsProps = {
    ...loadersOf(capabilities, url, data),
    // The block shows one repository, and no list.
    repos: async () => ({ items: [] }),
    location: blockLocation(location, view),
    onLocationChange: (next, details) => {
      if (next == null || next.view === "create") return;
      const commits = next.tab === "commits";
      setView(commits ? { tab: "commits", commit: next.commit } : { tab: "files" });
      // Another tab of the same ref keeps the page: its folder or its file shows again on the tab Files.
      const tabOnly = commits || (view.tab === "commits" && next.path == null && next.file == null);
      if (tabOnly && next.ref === location.ref) return;
      navigate(capabilities, pageLink(codeUrl(address, next)), { preserveState: true, replace: details.replace });
    },
    getHref: (next) => {
      if (next == null) return cloudApp.href({ to: "/projects/{address}", params: { address } });
      if (next.view !== "create" && next.commit != null) {
        return cloudApp.href({
          to: "/projects/{address}/commit/{commit}",
          params: { address, commit: next.commit },
        });
      }
      return codeUrl(address, next);
    },
  };
  // The block has no prop for the layout of one repository: the provider takes the props and
  // `ArtifactsLayout` takes the repository view, without the repository picker.
  return (
    <ArtifactsProvider props={props}>
      <ArtifactsLayout repository={<ArtifactsRepoBrowser back={false} />} />
    </ArtifactsProvider>
  );
}
