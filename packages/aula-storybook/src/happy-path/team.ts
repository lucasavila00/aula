// The team, the project, the video and the draft that the data of the happy path is about. The stories after the publish
// of version 3 are on 22 December.

export const APP = "https://videos.example.com";
export const ADDRESS = "explainer-videos";
export const PROJECT_NAME = "Explainer videos";

/** Ana is signed in: she wrote the draft with her agent. */
export const ANA = "ana@acme.test";
export const BEN = "ben@acme.test";
export const CLARA = "clara@acme.test";
export const DIEGO = "diego@acme.test";

export const VIDEO = "bank-funding-and-solvency";
export const VIDEO_TITLE = "Bank Funding and Solvency";

export const DRAFT = "Explain the money above the insured line";
export const BRANCH = "ana-insured-line-1219";

/** The commits of the draft, the oldest first. The fake repository of `data.ts` makes each hash from the content. */
export const FIRST_COMMIT = "76af0fa851b6c3529b7d5bc24fc599397c83cc8b";
export const SECOND_COMMIT = "a1ddbb9fa7150d1d3dfe24ead50ec78a9c48d560";
/** The newest commit of the draft. */
export const HEAD = "684448063a20b5c033111dfe11fb1c431dfc3ead";
/** The time of the newest commit. */
export const TIME = "2026-12-19T14:05:00Z";

/** The path of a video of the revision `revision` of the draft. */
export const revisionLinkOf = (revision: number, localId: string): string =>
  `/acme/projects/${ADDRESS}/revisions/${String(revision)}/videos/${localId}/${BRANCH}`;

/** The link id of a video: it stays the same in each version. */
export const linkIdOf = (address: string, id: string): string =>
  btoa(`${address}/${id}`).replaceAll("=", "").slice(-22).padStart(22, "A");
/** The link of a published video. It has the key of the video, and no address. */
export const videoLinkOf = (address: string, id: string): string => `/acme/v/${linkIdOf(address, id)}`;
