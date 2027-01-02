// The code of a project: the browser of the files (Cloudflare's Kumo block, kumo/artifacts/), and the changed files
// between two commits. The props of the page have the data. The block reads it with functions that give a promise. The tab
// Commits is a link to the page of the commits of the branch.

import type { Capabilities } from "@beff/diy";
import { navigate } from "aula-inertia/react";

import { cloudApp } from "./app.ts";
import type { CloudInertiaCapability, FetchCapability } from "./capabilities.ts";
import {
  type ChangedFile,
  type CodeChanges,
  type CodeLocation,
  type CodeProps,
  fileLinesParser,
} from "./generated/contract.ts";
import { jsonAt } from "./json-answer.ts";
import { ArtifactsProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { LabelsContext } from "./kumo/artifacts/artifacts-labels.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";
import type { ArtifactsDiffFile, ArtifactsDiffFileLines, ArtifactsFile } from "./kumo/artifacts/artifacts-types.ts";
import {
  ArtifactsDiffBrowser,
  ArtifactsLayout,
  type ArtifactsLoaders,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { kumoLabels } from "./kumo-labels.ts";
import { codeLink } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** A changed file as the block takes it. */
function diffFile({ path, oldPath, status, oldMode, newMode, diff }: ChangedFile): ArtifactsDiffFile {
  const file = { path, ...(oldPath == null ? {} : { oldPath }), status, oldMode, newMode };
  if (diff.kind === "binary") return { ...file, kind: "binary", additions: 0, deletions: 0, patch: "" };
  const { kind, additions, deletions } = diff;
  return { ...file, kind, additions, deletions, patch: "", oldHash: diff.old, newHash: diff.new };
}

/** The changed files, and their counts, as the block takes them. */
function diffOf({ files }: CodeChanges) {
  const shown = files.map(diffFile);
  const sum = (count: (file: ArtifactsDiffFile) => number) => shown.reduce((all, file) => all + count(file), 0);
  return {
    files: shown,
    stats: {
      filesChanged: shown.length,
      additions: sum((file) => file.additions),
      deletions: sum((file) => file.deletions),
    },
  };
}

/** The lines of one changed file, from the link `link`. The block catches an error, and shows it with its button Try again. */
async function linesAt(
  capabilities: Capabilities<FetchCapability>,
  link: string,
  { oldHash, newHash }: ArtifactsDiffFile,
): Promise<ArtifactsDiffFileLines> {
  const ids = new URLSearchParams();
  if (oldHash != null) ids.set("old", oldHash);
  if (newHash != null) ids.set("new", newHash);
  const got = await jsonAt(capabilities, `${link}?${ids.toString()}`);
  if (got._tag === "Left") throw new Error(got.left);
  const lines = fileLinesParser.parse(got.right);
  return { patch: lines.patch, oldFile: { contents: lines.old }, newFile: { contents: lines.new } };
}

/** The changed files between two commits. Each file asks for its own lines when a person gets to it. */
export function CodeDiff({
  capabilities,
  strings,
  changes,
}: {
  readonly capabilities: Capabilities<FetchCapability>;
  readonly strings: CloudStrings;
  readonly changes: CodeChanges;
}) {
  return (
    <LabelsContext.Provider value={kumoLabels(strings)}>
      <div className="@container/artifacts flex flex-col">
        <ArtifactsDiffBrowser {...diffOf(changes)} loadLines={(file) => linesAt(capabilities, changes.lines, file)} />
      </div>
    </LabelsContext.Provider>
  );
}

/** The data of the page that the block reads. */
type CodeData = Pick<CodeProps, "branches" | "tree" | "file"> & { readonly location: CodeLocation };

/** An error with a `code` that the block knows. The block writes the text. */
const refusal = (code: string): Error => Object.assign(new Error(code), { code });

/** What the block shows of the file at `path`. */
function fileOf({ tree, file }: CodeData, path: string): ArtifactsFile {
  if (tree == null) throw noRef();
  if (file == null || file.kind === "missing") throw refusal("NOT_FOUND");
  if (file.kind === "folder") throw refusal("IS_DIRECTORY");
  if (file.kind === "tooLarge") throw Object.assign(new Error("the file is too large"), { status: 413 });
  const { size, fileSize, url } = file;
  if (file.kind === "binary") return { path, file: { contents: "" }, isBinary: true, size, fileSize, url };
  return { path, file: { contents: file.text }, isBinary: false, size, fileSize, url };
}

const noRef = (): Error => refusal("REF_NOT_FOUND");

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
      if (tree == null) throw noRef();
      return tree.paths;
    },
    tree: async () => {
      if (tree == null) throw noRef();
      if (tree.folder == null) throw refusal("NOT_FOUND");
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
  strings,
  org,
  address,
  data,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  readonly org: string;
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
      navigate(capabilities, codeLink({ org, address }, next), { preserveState: true, replace: details.replace });
    },
    getHref: (next) => {
      if (next == null) return cloudApp.href({ to: "/{org}/projects/{address}", params: { org, address } });
      return cloudApp.href(codeLink({ org, address }, next));
    },
  };
  // The block has no prop for the layout of one repository: the provider takes the props and
  // `ArtifactsLayout` takes the repository view, without the repository picker.
  return (
    <LabelsContext.Provider value={kumoLabels(strings)}>
      <ArtifactsProvider props={props}>
        <ArtifactsLayout repository={<ArtifactsRepoBrowser back={false} />} />
      </ArtifactsProvider>
    </LabelsContext.Provider>
  );
}
