// aula-cloud-core: the data of aula-cloud's pages and cards, and the link formats that the Worker
// and the web app share. No I/O, no React and no Worker API.
export { cardLine } from "./card.ts";
export type { Card } from "./card.ts";
export {
  branchUrl,
  codeUrl,
  countLine,
  plural,
  repositoryUrl,
  shortTime,
  splitCodePath,
  videoLinks,
  videoName,
} from "./pages.ts";
export type {
  BranchProps,
  BranchesProps,
  BranchRow,
  BranchVideo,
  Check,
  CodeLocation,
  CodeProps,
  Level,
  Published,
  RepositoryProps,
  RepositoryRow,
  Series,
  Video,
  VideosProps,
} from "./pages.ts";
