// A scene process of `lonim web`: it imports the workspace's entry module (the projects, their
// scenes and the kit) and runs the text and render passes of chapters for the server
// (web/scenes.ts), over Node IPC (web/protocol.ts). Node keeps every module it imports, so the
// server stops this process after a change and starts a new one: then every module loads
// again. Each answer lists the modules this process has imported outside `node_modules`, so
// the server watches their folders.

import * as fs from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import type { FsCapability } from "../capabilities.ts";

const modules = new Set<string>();
registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    if (result.url.startsWith("file:")) {
      const file = fileURLToPath(result.url);
      if (!file.split(path.sep).includes("node_modules")) modules.add(file);
    }
    return result;
  },
});

const { Parsers } = await import("../parsers.ts");
const { findWorkspace } = await import("../project.ts");
const { inProcess, runnerWorkspace } = await import("../runner.ts");
const { answer } = await import("./scenes.ts");

const capabilities = Capabilities.create<FsCapability>({ fs });
// An error here (no theme module, say) is the answer to each request.
const runner = findWorkspace(capabilities, process.cwd())
  .then(runnerWorkspace)
  .then((workspace) => inProcess(capabilities, workspace));

process.on("message", (message: unknown) => {
  const request = Parsers.SceneRequest.parse(message);
  void answer(runner, request).then((result) => {
    process.send?.(Parsers.SceneAnswer.parse({ id: request.id, result, modules: [...modules] }));
  });
});
// The server is gone: so is this process.
process.on("disconnect", () => process.exit());
