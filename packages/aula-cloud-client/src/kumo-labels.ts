// The texts of Kumo's `Artifacts` block (kumo/artifacts/) in the language of the person.
import { fileSizeText, counted, countText } from "aula-ui/numbers";
import { fill, plural, type Plural } from "aula-ui/ui-catalog";

import { ARTIFACTS_DEFAULT_LABELS, type ArtifactsLabels } from "./kumo/artifacts/artifacts-labels.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The texts of the features that the web app does not show: the list of the repositories, a new repository, the clone, the fork,
 * the tokens, the commits and the comparison. They stay in English. A new text of the block that is not here is a type error below. */
type NotShown =
  | "actionUnavailable"
  | "searchFailed"
  | "retryCommits"
  | "createFromScratch"
  | "importFromExisting"
  | "importExisting"
  | "searchRepositories"
  | "timeAgo"
  | "repositories"
  | "newRepository"
  | "loadRepositoriesFailed"
  | "loadMoreRepositoriesFailed"
  | "noRepositories"
  | "noRepositoriesCanCreate"
  | "noRepositoriesHint"
  | "noRepositoryMatches"
  | "pushed"
  | "noPushes"
  | "howToStart"
  | "startEmpty"
  | "startImport"
  | "sourceUrl"
  | "sourceUrlRule"
  | "branch"
  | "branchPlaceholder"
  | "name"
  | "nameRule"
  | "description"
  | "createRepository"
  | "importRepository"
  | "createFailed"
  | "importFailed"
  | "switchRepository"
  | "allRepositories"
  | "backToRepositories"
  | "fork"
  | "forkTitle"
  | "forkName"
  | "forkRepository"
  | "forkFailed"
  | "delete"
  | "repositoryActions"
  | "deleteLabel"
  | "keepRepository"
  | "clone"
  | "cloneTitle"
  | "cloneDescription"
  | "copyCloneCommand"
  | "noRemote"
  | "noRemoteDescription"
  | "gitUrl"
  | "tokenFailed"
  | "copyRow"
  | "copiedUntil"
  | "tokens"
  | "cloneCopyFailed"
  | "noMessage"
  | "readMobileTreeFailed"
  | "loadCommitsFailed"
  | "loadMoreCommitsFailed"
  | "noCommits"
  | "noCommitsHint"
  | "committed"
  | "browseFiles"
  | "browseFilesAt"
  | "agent"
  | "allCommits"
  | "loadCommitFailed"
  | "parentMissing"
  | "parent"
  | "firstCommit"
  | "noFilesChanged"
  | "tooManyFilesChanged"
  | "fileStatus"
  | "diffLayout"
  | "loadDiffFailed"
  | "compare"
  | "compareTitle"
  | "compareBase"
  | "compareHead"
  | "compareFailed"
  | "compareEmpty"
  | "compareEmptyHint"
  | "compareNothingHint"
  | "compareFiles"
  | "compareCommits"
  | "compareViews"
  | "commitsAhead"
  | "loadTokensFailed"
  | "noTokens"
  | "noTokensHint"
  | "tokenScope"
  | "tokenState"
  | "created"
  | "expires"
  | "expired"
  | "revoke"
  | "tokenActions"
  | "tokenActionsFor"
  | "revokeTokenTitle"
  | "revokeTokenHint"
  | "revokeTokenFor"
  | "revokeToken"
  | "keep"
  | "revokeFailed";

const NOT_SHOWN: Pick<ArtifactsLabels, NotShown> = ARTIFACTS_DEFAULT_LABELS;

export const kumoLabels = (strings: CloudStrings): ArtifactsLabels => {
  const { names, projectSettings, language } = strings;
  const { texts, of } = strings.code;
  const number = (count: number): string => countText(count, strings);
  const count = (forms: Plural, total: number): string => counted(forms, total, strings);
  return {
    ...NOT_SHOWN,
    ...texts,
    deleteTitle: (name) => fill(projectSettings.archiveTitle, { name }),
    deleteDescription: projectSettings.archiveAsks,
    deleteConfirmLabel: projectSettings.projectName,
    deleteRepository: projectSettings.archiveProject,
    deleteFailed: projectSettings.archiveFailed,
    somethingWentWrong: projectSettings.somethingWrong,
    copyToClipboard: (name) => fill(projectSettings.copyName, { name }),
    cancel: names.cancel,
    repositoryCrumbs: texts.repositoryTabs,
    matchCount: (shown, total) =>
      fill(plural(of.matchCount, total, language), { shown: number(shown), count: number(total) }),
    openFailed: (name) => fill(of.openFailed, { name }),
    openFolderFailed: (name) => fill(of.openFailed, { name }),
    openFileFailed: (name) => fill(of.openFailed, { name }),
    refButton: (name) => fill(of.refButton, { name }),
    filesButton: (name) => fill(of.filesButton, { name }),
    fileSheetDescription: (ref, total) => fill(plural(of.fileSheet, total, language), { ref, count: number(total) }),
    lines: (total) => count(of.lines, total),
    contentsOf: (name) => fill(of.contentsOf, { name }),
    showingRows: (shown, total) => fill(of.showingRows, { shown: number(shown), total: number(total) }),
    jsonEntries: (total, list) => count(list ? of.items : of.keys, total),
    showingJsonEntries: (shown, total, list) =>
      fill(list ? of.showingItems : of.showingKeys, { shown: number(shown), total: number(total) }),
    hiddenEntries: (total) => count(of.hiddenEntries, total),
    moreJsonEntries: (total) => fill(of.more, { count: number(total) }),
    showingLines: (shown, total) => fill(of.showingLines, { shown: number(shown), total: number(total) }),
    showAllLines: (total) => fill(of.showAllLines, { count: number(total) }),
    pdfLimit: (limit, size) => (size == null ? fill(of.pdfOver, { limit }) : fill(of.pdfSize, { limit, size })),
    count: number,
    fileSize: (megabytes) => fileSizeText(megabytes, strings),
    tooLargeToPreview: (size) => fill(of.tooLargeToPreview, { size }),
    readmeFailed: (name) => fill(of.readmeFailed, { name }),
    revealInTree: (name) => fill(of.revealInTree, { name }),
    fileCount: (total) => count(of.fileCount, total),
    noFileMatches: (name) => fill(of.noFileMatches, { name }),
    noMatchInFolders: (total) => count(of.noMatchInFolders, total),
    filesChanged: (total) => count(of.filesChanged, total),
    filesChangedAtLeast: (total) => fill(of.filesChangedAtLeast, { count: number(total) }),
    changesTo: (name) => fill(of.changesTo, { name }),
    diffOldSide: (name) => fill(of.oldSide, { name }),
    diffNewSide: (name) => fill(of.newSide, { name }),
    diffStats: (additions, deletions) =>
      fill(of.diffStats, { additions: count(of.additions, additions), deletions: count(of.deletions, deletions) }),
    renamedFrom: (name) => fill(of.renamedFrom, { name }),
    hiddenLines: (total) => count(of.hiddenLines, total),
    diffModeOnly: (from, to) => fill(of.modeOnly, { from, to }),
    diffTruncated: (shown, omitted) =>
      omitted == null || omitted === 0
        ? fill(of.truncatedFirst, { shown: number(shown) })
        : fill(of.truncated, { shown: number(shown), omitted: number(omitted) }),
  };
};
