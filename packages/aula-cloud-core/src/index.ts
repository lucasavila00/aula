// aula-cloud-core: the data of aula-cloud's pages and cards, the declaration of its web app
// (`cloudApp`), contract 1 with the aula of a video, and the link formats that the web app and
// the player share. No I/O and no React.
export { cloudApp } from "./app.ts";
export type { CloudDecl } from "./app.ts";
export type * from "./generated/contract.ts";
export { appArtifactsUrl, ARTIFACTS_API } from "./artifacts.ts";
export {
  CONTRACT,
  CONTRACT_AULA,
  HOST_FILE,
  NPM_FOLDER,
  cueHash,
  readHostData,
  readLiteStart,
  readPlayerMessage,
} from "./contract.ts";
export type { ContractAula, Read } from "./contract.ts";
export { Parsers } from "./parsers.ts";
export type {
  AulaPlayer,
  AulaProgram,
  BuildBuilt,
  BuildError,
  BuildWarning,
  BuildFailed,
  BuildCdn,
  BuildMetadata,
  BuildCueKey,
  MissingCue,
  NarratorPick,
  BuildSite,
  BuildVideo,
  HostData,
  LiteStart,
  PlayerMessage,
  Watched,
} from "./parsers.ts";
export type { Snapshot } from "./snapshot.ts";
export {
  changesLine,
  clockOf,
  codeUrl,
  COMMITS_PER_PAGE,
  countLine,
  dayTime,
  plural,
  shortTime,
  videoChangesLine,
  videoRowLine,
} from "./pages.ts";
