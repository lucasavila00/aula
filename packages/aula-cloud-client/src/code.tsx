// The code of a project: the browser of the files (Cloudflare's Kumo block, kumo/artifacts/), and the changed files
// between two commits. The props of the page have the data. The block reads it with functions that give a promise. The tab
// Commits is a link to the page of the commits of the branch.

import type { Capabilities } from "@beff/diy";
import { navigate } from "aula-inertia/react";

import { cloudApp } from "./app.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ChangedFile, CodeChanges, CodeLocation, CodeProps } from "./generated/contract.ts";
import { ArtifactsProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";
import type { ArtifactsDiffFile, ArtifactsFile } from "./kumo/artifacts/artifacts-types.ts";
import {
  ArtifactsDiffBrowser,
  ArtifactsLayout,
  type ArtifactsLoaders,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { codeLink } from "./page-texts.ts";

/** A changed file as the block takes it. */
function diffFile({ path, oldPath, status, oldMode, newMode, diff }: ChangedFile): ArtifactsDiffFile {
  const file = { path, ...(oldPath == null ? {} : { oldPath }), status, oldMode, newMode };
  if (diff.kind !== "text")
    return { ...file, kind: diff.kind === "binary" ? "binary" : "too_large", additions: 0, deletions: 0, patch: "" };
  const { kind, additions, deletions, patch } = diff;
  return {
    ...file,
    kind,
    additions,
    deletions,
    patch,
    oldFile: { contents: diff.old },
    newFile: { contents: diff.new },
  };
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

/** The functions that the block reads the data with. */
function loadersOf(data: CodeData): Omit<ArtifactsLoaders, "repos"> {
  const { location, branches, tree } = data;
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
  };
}

/** The place of a page as the block takes it: a missing field is left out. */
function blockLocation(location: CodeLocation): ArtifactsRepoLocation {
  return {
    repo: location.repo,
    ref: location.ref,
    ...(location.path == null ? {} : { path: location.path }),
    ...(location.file == null ? {} : { file: location.file }),
  };
}

/** The code browser of a project, at the ref and the path of the URL of the page. */
export function CodeBrowser({
  capabilities,
  space,
  address,
  data,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  readonly data: CodeData;
}) {
  const { location, branches } = data;
  const props: ArtifactsProps = {
    ...loadersOf(data),
    // The block shows one repository, and no list.
    repos: async () => ({ items: [] }),
    location: blockLocation(location),
    // The page of the commits is that of a branch.
    commitsTab: branches.some(({ name }) => name === location.ref),
    onLocationChange: (next, details) => {
      if (next == null) return;
      navigate(capabilities, codeLink({ space, address }, next), { preserveState: true, replace: details.replace });
    },
    getHref: (next) => {
      if (next == null) return cloudApp.href({ to: "/{space}/projects/{address}", params: { space, address } });
      return cloudApp.href(codeLink({ space, address }, next));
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
