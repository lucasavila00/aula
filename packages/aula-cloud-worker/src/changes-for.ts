// What a commit changes, for the pages and list: the snapshot of the current pipeline of the commit
// and the snapshot of the current pipeline of its base, diffed on demand with the cloud component of
// aula (the Rust `diff-snapshots` that the Worker bundles, `aula-engine/cloud`); no diff is stored in R2.
// A published review keeps its source and base in Git.

import type { Capabilities } from "@beff/diy";
import { type Changes, Parsers, videoLinks } from "aula-cloud-core";
import { cloud } from "aula-engine/cloud";
import { parseJson } from "aula-engine/errors";

import { readSnapshot } from "./build.ts";
import { versionsOfRepository } from "./cache.ts";
import type { BindingsCapability } from "./capabilities.ts";
import { changesOf } from "./changes.ts";
import { settings } from "./env.ts";
import { currentPipeline } from "./records.ts";
import { historyOf, repository as openRepository } from "./repos.ts";
import { publishBase } from "./squash.ts";

/** The reviewed base of a version or its source, or the latest version in a draft’s history. */
export async function baseCommitOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<string | null | undefined> {
  const versions = await versionsOfRepository(capabilities, repository);
  const version = versions.find((item) => item.commit === commit || item.source === commit);
  if (version != null) return version.base;
  if (versions.length === 0) return null;
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return null;
  const history = await historyOf(repo, commit);
  return publishBase(versions, history)?.commit;
}

/** The snapshot of the newest passed build pipeline of `commit`, or null when it has none. */
async function snapshotOf(capabilities: Capabilities<BindingsCapability>, repository: string, commit: string) {
  const pipeline = await currentPipeline(capabilities, "build", repository, commit);
  return pipeline == null ? null : await readSnapshot(capabilities, pipeline.id);
}

/** What the build of `commit` changes from its base, or null while it has none: the build runs or
 * failed, it has no snapshot, or its base has none. The link of a video is of this commit, or of
 * main for a removed video. */
export async function changesFor(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
  href: (video: string) => string | null | undefined,
  review?: { readonly source: string; readonly base: string | null | undefined } | null | undefined,
): Promise<Changes | null | undefined> {
  const { app } = settings(capabilities.bindings);
  const head = await snapshotOf(capabilities, repository, review?.source ?? commit);
  if (head == null) return null;
  const baseCommit = review == null ? await baseCommitOf(capabilities, repository, commit) : review.base;
  const base = baseCommit == null ? null : await snapshotOf(capabilities, repository, baseCommit);
  if (baseCommit != null && base == null) return null;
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
