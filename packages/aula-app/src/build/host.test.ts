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
  test("prebuilt bundle path never calls env.bundler() and emits engine then project stages", async () => {
    const stages: string[] = [];
    let bundlerCalls = 0;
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
      bundler: () => {
        bundlerCalls += 1;
        return Promise.reject(new Error("bundler must not be called for a prebuilt bundle"));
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
    expect(bundlerCalls).toBe(0);
    expect(stages).toEqual(["engine", "project"]);
    expect(result.videos).toEqual({
      _tag: "Right",
      right: [{ name: "demo", title: "Demo" }],
    });
  });

  test("zip path (bundle() => null) lazily calls env.bundler()", async () => {
    let bundlerCalls = 0;
    const listed = Promise.withResolvers<Extract<FromBuild, { kind: "listed" }>>();
    const send = buildHost({
      post: (message) => {
        if (message.kind === "files") {
          let answer: FilesAnswer;
          switch (message.question.kind) {
            case "bundle":
              answer = { kind: "bundle", result: null };
              break;
            case "name":
              answer = { kind: "name", name: "demo" };
              break;
            case "read":
              answer = {
                kind: "read",
                text: message.question.path === "index.ts" ? "export default 1;\n" : null,
              };
              break;
            case "list":
              answer = { kind: "list", names: [] };
              break;
            case "bytes":
              answer = { kind: "bytes", bytes: null };
              break;
          }
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
        if (message.kind === "listed") listed.resolve(message);
      },
      bundler: () => {
        bundlerCalls += 1;
        return Promise.resolve({
          build: () =>
            Promise.resolve({
              errors: [],
              warnings: [],
              outputFiles: [
                { path: "bundle.js", contents: new Uint8Array(), hash: "", text: BUNDLE.code },
                { path: "bundle.js.map", contents: new Uint8Array(), hash: "", text: BUNDLE.map },
              ],
              metafile: { inputs: {}, outputs: {} },
              mangleCache: {},
            }),
        });
      },
      modules: {
        load: () =>
          Promise.resolve({
            url: "blob:zip",
            exports: { default: [defineProject({ music: false, title: "Demo", chapters: [] })] },
          }),
      },
      player: { "@beff/aula": "https://site.test/assets/abc/aula.js" },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { forced: null, runnable: ["aula-voice"] },
    });

    send({ kind: "list", id: 2 });
    const result = await listed.promise;
    expect(bundlerCalls).toBe(1);
    expect(result.videos).toEqual({
      _tag: "Right",
      right: [{ name: "demo", title: "Demo" }],
    });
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
      bundler: () => Promise.reject(new Error("bundler must not be called")),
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
