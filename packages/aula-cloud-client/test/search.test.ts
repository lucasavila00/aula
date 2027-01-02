// The search of the home page (#3731): what shows for a text, and what is highlighted.
import { expect, test } from "vitest";

import type { Playlist, ProjectRow } from "../src/generated/contract.ts";
import { partsOf, type SearchResult, searchProjects } from "../src/search.ts";

/** A playlist: each video is `[localId, title]`. */
const playlist = (title: string, ...videos: readonly (readonly [string, string])[]): Playlist => ({
  title,
  videos: videos.map(([localId, videoTitle]) => ({
    localId,
    title: videoTitle,
    chapters: 4,
    seconds: 200,
    link: `/acme/v/${localId}`,
    still: "",
    lostIssues: 0,
  })),
});
const project = (address: string, name: string, ...playlists: readonly Playlist[]): ProjectRow => ({
  org: "acme",
  address,
  name,
  visibility: "private",
  archived: null,
  openDrafts: 0,
  openIssues: 0,
  playlists,
});

const PROJECTS = [
  project(
    "money",
    "Finance course",
    playlist("Basics", ["what-is-money", "What is money?"], ["bonds", "Bonds"]),
    playlist("Banks", ["bank-funding", "How a bank gets its money"], ["solvency", "Solvency"]),
    playlist("Markets", ["shares", "Shares"], ["options", "Options"]),
  ),
  project(
    "treinamento",
    "Treinamento da equipe",
    playlist("Introdução", ["boas-vindas", "Boas-vindas"], ["seguranca", "Segurança da informação"]),
  ),
  project("formacion", "Formación", playlist("Año nuevo", ["ninos", "Los niños y la energía"])),
  project("safety", "Security"),
];

/** Each text of a project that the search reads. */
const textsOf = ({ project: { name, address, playlists } }: SearchResult["projects"][number]): readonly string[] => [
  name,
  address,
  ...playlists.flatMap(({ title, videos }) => [title, ...videos.flatMap((one) => [one.title, one.localId])]),
];

/** The projects, the playlists and the videos that show, as text. `@` is an address or an id that shows. */
const shown = ({ projects }: SearchResult): readonly string[] =>
  projects.map(
    (one) =>
      `${one.project.name}${one.byAddress ? ` @${one.project.address}` : ""}: ${one.playlists
        .map(
          (of) =>
            `${of.playlist.title} (${of.videos.map(({ title, localId }) => title + (one.byLocalId.has(localId) ? ` @${localId}` : "")).join(", ")})`,
        )
        .join(" / ")}${one.more ? " / more" : ""}`,
  );
/** The texts with a highlight, with the highlighted parts in brackets. */
const marked = ({ projects, words }: SearchResult): readonly string[] =>
  [...new Set(projects.flatMap(textsOf))].flatMap((text) => {
    const parts = partsOf(text, words);
    return parts.some(({ found }) => found)
      ? [parts.map((part) => (part.found ? `[${part.text}]` : part.text)).join("")]
      : [];
  });

const FINANCE = "Finance course: Basics (What is money?, Bonds) / Banks (How a bank gets its money, Solvency) / more";

test("with no word, the page has all the projects, with the first two playlists of each", () => {
  for (const text of ["", "  ", "?"]) {
    const result = searchProjects(PROJECTS, text);
    expect(shown(result)).toEqual([
      FINANCE,
      "Treinamento da equipe: Introdução (Boas-vindas, Segurança da informação)",
      "Formación: Año nuevo (Los niños y la energía)",
      "Security: ",
    ]);
    expect(marked(result)).toEqual([]);
  }
});

const ROWS: readonly (readonly [what: string, text: string, shown: readonly string[], marked: readonly string[]])[] = [
  ["the title of a video: only this video", "solv", ["Finance course: Banks (Solvency)"], ["[Solv]ency", "[solv]ency"]],
  [
    "the localId of a video",
    "bank-funding",
    ["Finance course: Banks (How a bank gets its money @bank-funding)"],
    ["[Bank]s", "How a [bank] gets its money", "[bank]-[funding]"],
  ],
  [
    "a playlist past the first two: all its videos",
    "markets",
    ["Finance course: Markets (Shares, Options)"],
    ["[Markets]"],
  ],
  ["a project: as without a search", "finance", [FINANCE], ["[Finance] course"]],
  ["a project and a video past its first two playlists", "course", [FINANCE], ["Finance [course]"]],
  [
    "words in any order, in the texts of a video and of its project",
    "bonds finance",
    ["Finance course: Basics (Bonds)"],
    ["[Finance] course", "[Bonds]", "[bonds]"],
  ],
  [
    "words in the texts of a playlist and of its project",
    "FINANCE banks",
    ["Finance course: Banks (How a bank gets its money, Solvency)"],
    ["[Finance] course", "[Banks]"],
  ],
  ["a word that is nowhere, with one that is", "bonds zebra", [], []],
  ["a part of a word, in a project with no video", "secur", ["Security: "], ["[Secur]ity"]],
  [
    "Portuguese, with no accents",
    "introducao",
    ["Treinamento da equipe: Introdução (Boas-vindas, Segurança da informação)"],
    ["[Introdução]"],
  ],
  [
    "Portuguese, with accents and capital letters",
    "SEGURANÇA informação",
    ["Treinamento da equipe: Introdução (Segurança da informação)"],
    ["[Segurança] da [informação]", "[seguranca]"],
  ],
  [
    "Spanish",
    "ninos energia",
    ["Formación: Año nuevo (Los niños y la energía)"],
    ["Los [niños] y la [energía]", "[ninos]"],
  ],
  [
    "the address of a project, which its name does not have",
    "money",
    [FINANCE.replace(":", " @money:")],
    ["[money]", "What is [money]?", "what-is-[money]", "How a bank gets its [money]"],
  ],
  ["another letter", "solvancy", ["Finance course: Banks (Solvency)"], ["[Solvency]", "[solvency]"]],
  ["another first letter", "zolvency", ["Finance course: Banks (Solvency)"], ["[Solvency]", "[solvency]"]],
  ["a letter less", "solvncy", ["Finance course: Banks (Solvency)"], ["[Solvency]", "[solvency]"]],
  ["a letter more", "solvenncy", ["Finance course: Banks (Solvency)"], ["[Solvency]", "[solvency]"]],
  ["two letters in the wrong order", "slovency", ["Finance course: Banks (Solvency)"], ["[Solvency]", "[solvency]"]],
  ["two wrong letters", "zolvancy", [], []],
  [
    "one wrong letter in a word of 4 letters",
    "bamk",
    ["Finance course: Banks (How a bank gets its money, Solvency)"],
    ["[Bank]s", "How a [bank] gets its money", "[bank]-funding"],
  ],
];
for (const [what, text, rows, parts] of ROWS)
  test(`${what}: “${text}”`, () => {
    const result = searchProjects(PROJECTS, text);
    expect(shown(result)).toEqual(rows);
    expect(marked(result)).toEqual(parts);
  });

test("a project that matches also shows a match that is past its first two playlists", () => {
  const [money] = PROJECTS;
  const result = searchProjects(
    [{ ...money!, playlists: [...money!.playlists, playlist("More", ["finance-quiz", "Quiz"], ["end", "The end"])] }],
    "finance",
  );
  expect(shown(result)).toEqual([FINANCE.replace(" / more", " / More (Quiz @finance-quiz) / more")]);
});

test("another word with one other letter shows only when no text has the word as typed", () => {
  const projects = [project("a", "Money"), project("b", "Honey")];
  expect(shown(searchProjects(projects, "money"))).toEqual(["Money: "]);
  expect(shown(searchProjects(projects, "honey"))).toEqual(["Honey: "]);
  expect(shown(searchProjects(projects, "boney"))).toEqual(["Money: ", "Honey: "]);
});

test("digits, and letters with digits, can have one wrong character, and not two", () => {
  const projects = [project("a", "Results of 2025"), project("b", "Lesson s3e5")];
  const found = (text: string) => marked(searchProjects(projects, text));
  expect(found("2026")).toEqual(["Results of [2025]"]);
  expect(found("2036")).toEqual([]);
  expect(found("s3e6")).toEqual(["Lesson [s3e5]"]);
  expect(found("s4e6")).toEqual([]);
});

test("a word of one or two characters can have one wrong character, with one highlight in each text", () => {
  const projects = [project("a", "Money"), project("b", "Bonds")];
  const found = (text: string) => marked(searchProjects(projects, text));
  expect(found("mx")).toEqual(["[Mo]ney"]);
  expect(found("z")).toEqual(["[M]oney", "[a]", "[B]onds", "[b]"]);
});

test("an accent that is a character of its own is one letter in the highlight", () => {
  const result = searchProjects([project("intro", "Introdução ao curso".normalize("NFD"))], "introducao");
  expect(marked(result)).toEqual(["[Introdução] ao curso"]);
});
