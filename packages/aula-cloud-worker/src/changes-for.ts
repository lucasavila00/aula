// What a commit changes, for the pages and list: the snapshot of the current pipeline of the commit
// and the snapshot of the current pipeline of its base, diffed on demand with the cloud component of
// aula (the Rust `diff-snapshots` that the Worker bundles, `aula-engine/cloud`); no diff is stored in R2.
// A published review keeps its source and base in Git.

import type { Capabilities } from "@beff/diy";
import { type Changes, Parsers, type Snapshot, type Version, videoLinks } from "aula-cloud-core";
import { cloud } from "aula-engine/cloud";
import { parseJson } from "aula-engine/errors";
import type { RunStorageCapability } from "aula-engine/run-storage";

import { getSnapshotMemoized } from "./build.ts";
import { getVersionsMemoized, versionsOfRepository } from "./cache.ts";
import type { BindingsCapability } from "./capabilities.ts";
import { changesOf } from "./changes.ts";
import { settings } from "./env.ts";
import { currentOf, getPipelinesMemoized } from "./records.ts";
import { getHistoryMemoized, type HistoryCommit, historyOf, repository as openRepository } from "./repos.ts";
import { publishBase } from "./squash.ts";

/** The reviewed base of a version or its source, or the latest version in the history of a draft.
 * `readHistory` reads the history of the commit: only a commit that is no version needs it. */
async function baseIn(
  versions: readonly Version[],
  commit: string,
  readHistory: () => Promise<ReadonlyMap<string, HistoryCommit> | null | undefined>,
): Promise<string | null | undefined> {
  const version = versions.find((item) => item.commit === commit || item.source === commit);
  if (version != null) return version.base;
  if (versions.length === 0) return null;
  const history = await readHistory();
  return history == null ? null : publishBase(versions, history)?.commit;
}

/** The base of a commit, for a tool that has no `runStorage`. */
export async function baseCommitOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<string | null | undefined> {
  return baseIn(await versionsOfRepository(capabilities, repository), commit, async () => {
    using repo = await openRepository(capabilities, repository);
    return repo == null ? null : await historyOf(repo, commit);
  });
}

/** The snapshot of the newest passed build pipeline of `commit`, or null when it has none. */
async function snapshotOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
): Promise<Snapshot | null | undefined> {
  const pipeline = currentOf(await getPipelinesMemoized(capabilities, repository, commit));
  return pipeline == null ? null : getSnapshotMemoized(capabilities, pipeline.id);
}

/** The base of `commit` and its snapshot. A `review` names its base. */
async function baseOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
  review: { readonly base: string | null | undefined } | null | undefined,
): Promise<{ readonly baseCommit: string | null | undefined; readonly base: Snapshot | null | undefined }> {
  const baseCommit =
    review == null
      ? await baseIn(await getVersionsMemoized(capabilities, repository), commit, () =>
          getHistoryMemoized(capabilities, repository, commit),
        )
      : review.base;
  return { baseCommit, base: baseCommit == null ? null : await snapshotOf(capabilities, repository, baseCommit) };
}

/** What the build of `commit` changes from its base, or null while it has none: the build runs or
 * failed, it has no snapshot, or its base has none. The link of a video is of this commit, or of
 * main for a removed video. */
export async function changesFor(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
  href: (video: string) => string | null | undefined,
  review?: { readonly source: string; readonly base: string | null | undefined } | null | undefined,
): Promise<Changes | null | undefined> {
  const { app } = settings(capabilities.bindings);
  const pipeline = currentOf(await getPipelinesMemoized(capabilities, repository, review?.source ?? commit));
  if (pipeline == null) return null;
  const [head, { baseCommit, base }] = await Promise.all([
    getSnapshotMemoized(capabilities, pipeline.id),
    baseOf(capabilities, repository, commit, review),
  ]);
  if (head == null || (baseCommit != null && base == null)) return null;
  const baseText = base == null ? null : JSON.stringify(base);
  const json = (await cloud()).diffSnapshots(baseText, JSON.stringify(head));
  const value = parseJson(json);
  if (value._tag === "Left") throw new Error("the diff of the snapshots of aula is not JSON");
  const parsed = Parsers.Diff.safeParse(value.right);
  if (!parsed.success) throw new Error("the diff of the snapshots of aula has a bad shape");
  return changesOf(
    baseCommit,
    parsed.data,
    base,
    head,
    (video, removed) => videoLinks(app, repository, [video], removed ? null : commit)[0],
    href,
  );
}
