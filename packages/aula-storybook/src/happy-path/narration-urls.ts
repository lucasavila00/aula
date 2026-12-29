// The page Narration URLs of the happy path: Ana and Clara, the two admins, made them for the team.
import type { NarrationUrl, NarrationUrlsProps } from "../../../aula-cloud-client/src/generated/contract.ts";
import { homePage, openItems } from "./data.ts";
import { ANA, CLARA } from "./team.ts";

const at = (time: string): string => `2026-12-${time}:00.000Z`;
/** A URL that works and that nobody used. */
const url = (id: number, name: string, by: string, made: string, expiresAt: string): NarrationUrl => ({
  id,
  name,
  made: { person: by, time: at(made) },
  expiresAt,
  expired: null,
  works: true,
  sentences: 0,
  characters: 0,
  usedAt: null,
});

export const narrationUrls: NarrationUrlsProps = {
  ...homePage,
  org: "acme",
  orgName: "Acme",
  openItems,
  urls: {
    items: [
      url(4, "For Diego", CLARA, "22T09:30", "2027-01-21T09:30:00.000Z"),
      {
        ...url(3, "For Ben", ANA, "21T14:05", at("28T14:05")),
        sentences: 142,
        characters: 11_820,
        usedAt: at("22T08:12"),
      },
      {
        ...url(2, "For the launch video", CLARA, "18T10:20", at("25T10:20")),
        works: false,
        expired: { person: ANA, time: at("19T16:40") },
        sentences: 38,
        characters: 3104,
        usedAt: at("19T11:02"),
      },
      { ...url(1, "A first try", ANA, "17T15:00", at("18T15:00")), works: false },
    ],
    previousCursor: null,
    nextCursor: null,
  },
};
