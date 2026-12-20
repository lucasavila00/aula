// What a commit changes from two snapshots (changes.ts): the line diff of the engine joined with
// the items of the two snapshots, on demand (no stored diff).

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
      whole: false,
      head: "same",
      chapters: [{ id: "one", state: "changed", timeline: "-say   Hello.\n+say   Hello there." }],
    },
  ],
};

test("changesOf joins the engine diff with the two snapshots and gives the links", () => {
  const changes = changesOf("base-commit", diff, base, head, (video) => `/r/repo/@head/${video}/`);
  expect(changes).toEqual({
    base: "base-commit",
    aula: null,
    videos: [
      {
        id: "video",
        title: "A video",
        state: "changed",
        whole: false,
        head: { changed: false, before: "a".repeat(64), after: "a".repeat(64) },
        link: "/r/repo/@head/video/",
        chapters: [
          {
            id: "one",
            heading: "One",
            state: "changed",
            lines: [
              {
                change: "removed",
                kind: "say",
                seconds: 1,
                text: "Hello.",
                timing: undefined,
              },
              {
                change: "added",
                kind: "say",
                seconds: 1,
                text: "Hello there.",
                timing: undefined,
              },
            ],
            fingerprint: { before: "b".repeat(64), after: "c".repeat(64) },
          },
        ],
      },
    ],
  });
});

test("changesOf with no base snapshot makes every video new", () => {
  const none: Diff = {
    aula: null,
    videos: [{ id: "video", state: "new" }],
  };
  const changes = changesOf(null, none, null, head, (video, removed) =>
    removed ? `/r/repo/${video}/` : `/r/repo/@head/${video}/`,
  );
  expect(changes.base).toBeNull();
  expect(changes.videos[0]?.state).toBe("new");
  expect(changes.videos[0]?.chapters).toHaveLength(1);
  expect(changes.videos[0]?.chapters[0]?.state).toBe("new");
  expect(changes.videos[0]?.chapters[0]?.lines?.[0]?.change).toBe("added");
});
