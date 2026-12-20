// aula-cloud-core: the data of aula-cloud's pages and cards, the finished cues of the cloud voice,
// and the link formats that the Worker, the web app and the player share. No I/O, no React and no
// Worker API.
export { cardLine } from "./card.ts";
export { CONTRACT, CONTRACT_AULA } from "./contract.ts";
export type { ContractAula } from "./contract.ts";
export { Parsers } from "./parsers.ts";
export type {
  AulaBuildError,
  AulaBuildJson,
  AulaBuildTimes,
  CloudVoiceJson,
  NarrationCuesAnswer,
  NarrationCuesRequest,
} from "./parsers.ts";
export { isLimit, LIMIT_VARS, limitsOf } from "./limits.ts";
export type { Limits, LimitsOf, LimitVar } from "./limits.ts";
export { parseVersion, versionMessage, versionsOf } from "./version.ts";
export type { MainCommit, Squashed, Version, VersionMessage } from "./version.ts";
export type { Card } from "./card.ts";
export type {
  Diff,
  DiffChapter,
  DiffChapterState,
  DiffVideo,
  DiffVideoState,
  Snapshot,
  SnapshotChapterEntry,
  SnapshotItem,
  SnapshotVideoEntry,
} from "./diff.ts";
export {
  behindListLine,
  behindWarning,
  branchUrl,
  changesLine,
  codeUrl,
  commitUrl,
  commitsUrl,
  COMMITS_PER_PAGE,
  countLine,
  deploymentsUrl,
  draftsUrl,
  historyUrl,
  jobUrl,
  plural,
  repositoryUrl,
  retryJobUrl,
  shortTime,
  splitCodePath,
  versionUrl,
  videoLinks,
} from "./pages.ts";
export type {
  AuthorizeProps,
  BranchProps,
  BranchesProps,
  BranchRow,
  BranchVideo,
  BuildsProps,
  Check,
  CodeLocation,
  ChapterChange,
  Changes,
  CodeProps,
  CommitDetail,
  CommitProps,
  CommitRow,
  CommitsProps,
  DeploymentRow,
  DeploymentsProps,
  DraftFilter,
  DraftState,
  HistoryProps,
  JobDetail,
  JobKind,
  JobProps,
  JobRow,
  JobState,
  JobStep,
  PageProps,
  Pages,
  Published,
  RepositoryBuildsProps,
  RepositoryDeploymentsProps,
  RepositoryProps,
  RepositoryRow,
  ScriptKind,
  ScriptLine,
  Series,
  Video,
  VideoChange,
  VideoLink,
  VideoProps,
  VideosProps,
  VersionProps,
  VersionRow,
} from "./pages.ts";
