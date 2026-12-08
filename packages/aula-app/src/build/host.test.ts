import { describe, expect, test } from "vitest";

import { defineProject } from "@beff/aula";
import { PROVIDED_IMPORTS, type WorkspaceBundle } from "@beff/aula-bundle";

import { buildHost } from "./host.ts";
import type { FilesAnswer, FromBuild, ToBuild } from "./protocol.ts";

const BUNDLE: WorkspaceBundle = {
  name: "site",
  projects: [{ name: "demo", module: "01-demo/index.ts" }],
  code: `import { defineProject } from ${JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])};\nexport default [defineProject({ music: false, title: "Demo", chapters: [] })];\n`,
  map: '{"version":3,"sources":[],"mappings":""}',
};

describe("buildHost", () => {
  test("a prebuilt bundle: the engine loads, then the project, and the list has its videos", async () => {
    const stages: string[] = [];
    const listed = Promise.withResolvers<Extract<FromBuild, { kind: "listed" }>>();
    const send = buildHost({
      post: (message) => {
        if (message.kind === "stage") stages.push(message.stage);
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
        if (message.kind === "listed") listed.resolve(message);
      },
      modules: {
        load: () =>
          Promise.resolve({
            url: "blob:prebuilt",
            exports: { default: [defineProject({ music: false, title: "Demo", chapters: [] })] },
          }),
      },
      player: { "@beff/aula": "https://site.test/assets/abc/aula.js" },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { forced: null, runnable: ["aula-voice"] },
    });

    send({ kind: "list", id: 1 });
    const result = await listed.promise;
    expect(stages).toEqual(["engine", "project"]);
    expect(result.videos).toEqual({
      _tag: "Right",
      right: [{ name: "demo", title: "Demo" }],
    });
  });

  test("no files (the page answers no bundle): the list is empty", async () => {
    const listed = Promise.withResolvers<Extract<FromBuild, { kind: "listed" }>>();
    const send = buildHost({
      post: (message) => {
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle" ? { kind: "bundle", result: null } : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
        if (message.kind === "listed") listed.resolve(message);
      },
      modules: { load: () => Promise.reject(new Error("no bundle to load")) },
      player: { "@beff/aula": "https://site.test/assets/abc/aula.js" },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { forced: null, runnable: ["aula-voice"] },
    });

    send({ kind: "list", id: 2 });
    const result = await listed.promise;
    expect(result.videos).toEqual({ _tag: "Right", right: [] });
  });

  test("timing warnings are omitted from the page state message", async () => {
    const states: Extract<FromBuild, { kind: "state" }>[] = [];
    const send = buildHost({
      post: (message) => {
        if (message.kind === "state") states.push(message);
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
      },
      modules: {
        load: () =>
          Promise.resolve({
            url: "blob:prebuilt",
            exports: { default: [defineProject({ music: false, title: "Demo", chapters: [] })] },
          }),
      },
      player: { "@beff/aula": "https://site.test/assets/abc/aula.js" },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { forced: null, runnable: ["aula-voice"] },
    });

    send({ kind: "watch", watch: 1, name: "demo" });
    await expect.poll(() => states.length).toBeGreaterThan(0);
    expect(states.every((message) => !("warnings" in message.state))).toBe(true);
  });
});
