// What a commit changes from two snapshots (changes.ts): the paragraphs of the engine joined with
// the titles, the headings and the links, on demand (no stored diff).

import { expect, test } from "vitest";

import type { Diff, Snapshot } from "aula-cloud-core";

import { changesOf } from "../src/changes.ts";

const base: Snapshot = {
  aula: "0.42.0",
  videos: [
    {
      id: "video",
      title: "A video",
      head: "a".repeat(64),
      chapters: [
        {
          id: "one",
          heading: "One",
          fingerprint: "b".repeat(64),
          picture: "d".repeat(64),
          seconds: 12,
          items: [{ kind: "say", seconds: 1, text: "Hello." }],
        },
      ],
    },
  ],
};

const head: Snapshot = {
  aula: "0.42.0",
  videos: [
    {
      id: "video",
      title: "A video",
      head: "a".repeat(64),
      chapters: [
        {
          id: "one",
          heading: "One",
          fingerprint: "c".repeat(64),
          picture: "d".repeat(64),
          seconds: 12,
          items: [{ kind: "say", seconds: 1, text: "Hello there." }],
        },
      ],
    },
  ],
};

const diff: Diff = {
  aula: null,
  videos: [
    {
      id: "video",
      state: "changed",
      whole: true,
      head: "same",
      chapters: [
        {
          id: "one",
          state: "changed",
          seconds: 12,
          narration: true,
          picture: false,
          paragraphs: [
            {
              state: "changed",
              seconds: 1,
              text: [
                { text: "Hello" },
                { text: ".", change: "removed" },
                { text: " there.", change: "added" },
              ],
            },
          ],
        },
      ],
    },
  ],
};

test("changesOf joins the engine diff with the two snapshots and gives the links", () => {
  const changes = changesOf(
    "base-commit",
    diff,
    base,
    head,
    (video) => `/r/repo/@head/${video}/`,
    (video) => `/projects/repo/drafts/work/changes/${video}`,
  );
  expect(changes).toEqual({
    base: "base-commit",
    aula: null,
    many: false,
    videos: [
      {
        id: "video",
        title: "A video",
        state: "changed",
        whole: true,
        seconds: 12,
        head: { changed: false, before: "a".repeat(64), after: "a".repeat(64) },
        link: "/r/repo/@head/video/",
        href: "/projects/repo/drafts/work/changes/video",
        chapters: [
          {
            id: "one",
            heading: "One",
            state: "changed",
            seconds: 12,
            narration: true,
            picture: false,
            paragraphs: [
              {
                state: "changed",
                seconds: 1,
                text: [
                  { text: "Hello" },
                  { text: ".", change: "removed" },
                  { text: " there.", change: "added" },
                ],
                link: "/r/repo/@head/video/?t=1",
              },
            ],
            fingerprint: { before: "b".repeat(64), after: "c".repeat(64) },
            link: "/r/repo/@head/video/?t=12",
          },
        ],
      },
    ],
  });
});

test("changesOf with no base snapshot makes every video new", () => {
  const none: Diff = {
    aula: null,
    videos: [
      {
        id: "video",
        state: "new",
        chapters: [
          {
            id: "one",
            state: "new",
            seconds: 12,
            paragraphs: [{ state: "new", seconds: 1, text: [{ text: "Hello there." }] }],
          },
        ],
      },
    ],
  };
  const changes = changesOf(null, none, null, head, (video, removed) =>
    removed ? `/r/repo/${video}/` : `/r/repo/@head/${video}/`,
  );
  expect(changes.base).toBeNull();
  expect(changes.videos[0]?.state).toBe("new");
  expect(changes.videos[0]?.chapters).toHaveLength(1);
  expect(changes.videos[0]?.chapters[0]?.state).toBe("new");
  expect(changes.videos[0]?.chapters[0]?.paragraphs[0]?.text[0]?.text).toBe("Hello there.");
});
