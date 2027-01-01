// The cards of the video of the happy path in a chat, and of its draft in each state.
import type { ChatCard } from "aula-cloud-client/contract";
import { ADDRESS, APP, DRAFT, PROJECT_NAME, revisionLinkOf, VIDEO, VIDEO_TITLE, videoLinkOf } from "./team.ts";

const published = (video: string, title: string): ChatCard => ({
  kind: "main",
  link: `${APP}${videoLinkOf(ADDRESS, video)}`,
  title,
  address: ADDRESS,
  projectName: PROJECT_NAME,
});
export const card: ChatCard = published(VIDEO, VIDEO_TITLE);
export const otherCard: ChatCard = published("compound-interest", "How Interest Compounds");

const link = `${APP}${revisionLinkOf(3, VIDEO)}`;
export const cardDraft: ChatCard = {
  kind: "commit",
  link,
  title: VIDEO_TITLE,
  address: ADDRESS,
  projectName: PROJECT_NAME,
  draft: { name: DRAFT, state: "open", revision: 3, newest: 3, ready: null },
  version: null,
};
export const cardPublishedDraft: ChatCard = {
  ...cardDraft,
  draft: { name: DRAFT, state: "published", revision: 3, newest: 3, ready: null },
  version: 3,
};
export const cardClosedDraft: ChatCard = {
  ...cardDraft,
  draft: { name: DRAFT, state: "closed", revision: 3, newest: 3, ready: null },
};
/** The person watches an older revision, and a newer one is ready. */
export const cardOldRevision: ChatCard = {
  ...cardDraft,
  link: `${APP}${revisionLinkOf(2, VIDEO)}`,
  draft: { name: DRAFT, state: "open", revision: 2, newest: 3, ready: 3 },
};
/** The person watches an older revision, and the newest one is being prepared. */
export const cardOldRevisionPreparing: ChatCard = {
  ...cardDraft,
  link: `${APP}${revisionLinkOf(2, VIDEO)}`,
  draft: { name: DRAFT, state: "open", revision: 2, newest: 3, ready: null },
};
export const cardLong: ChatCard = {
  ...cardDraft,
  link: `${APP}${revisionLinkOf(12, VIDEO)}`,
  title: "What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money",
  draft: {
    name: "Show the names of the two banks on the screen, and say that the money moves at night",
    state: "open",
    revision: 12,
    newest: 15,
    ready: 14,
  },
};
