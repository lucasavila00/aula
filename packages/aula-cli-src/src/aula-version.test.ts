import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { FsCapability } from "./capabilities.ts";
import { assertAulaVersion, cliAulaVersion, projectAulaVersion } from "./aula-version.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL("cli.ts", import.meta.url));

const fsCapability = Capabilities.create<FsCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A project folder whose node_modules/@beff/aula has `version`. */
async function projectWithAula(version: string): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "aula-version-"));
  await fs.mkdir(path.join(folder, "node_modules", "@beff", "aula"), { recursive: true });
  await fs.writeFile(
    path.join(folder, "node_modules", "@beff", "aula", "package.json"),
    JSON.stringify({
      name: "@beff/aula",
      version,
      type: "module",
      exports: { ".": "./index.js" },
    }),
  );
  await fs.writeFile(path.join(folder, "node_modules", "@beff", "aula", "index.js"), "export {};\n");
  await fs.writeFile(
    path.join(folder, "index.ts"),
    'import { defineProject } from "@beff/aula";\nexport default defineProject({ title: "v", chapters: [] });\n',
  );
  return folder;
}

/** Runs `aula <command> <folder>` and returns exit code and stderr. */
function runAula(command: "check" | "web", folder: string): Promise<{ code: number | null; err: string }> {
  const child = spawn("node", [CLI, command, folder, ...(command === "web" ? ["--port", "0"] : [])], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
  // web starts a server on a match: stop it once it prints its URL (or after a short wait on mismatch).
  if (command === "web") {
    child.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("http://")) child.kill("SIGTERM");
    });
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill("SIGTERM"), 15_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, err });
    });
  });
}

describe("aula version check", () => {
  test("matching versions: the project's @beff/aula is the CLI's", () => {
    const cli = cliAulaVersion(fsCapability);
    const project = projectAulaVersion(fsCapability, path.join(ROOT, "examples/first-video"));
    expect(project).toBe(cli);
    expect(() => assertAulaVersion(fsCapability, path.join(ROOT, "examples/first-video"))).not.toThrow();
  });

  test("mismatching versions throw with both versions and the fix", async () => {
    const cli = cliAulaVersion(fsCapability);
    const folder = await projectWithAula("0.0.0-mismatch");
    try {
      expect(projectAulaVersion(fsCapability, folder)).toBe("0.0.0-mismatch");
      expect(() => assertAulaVersion(fsCapability, folder)).toThrow(
        `the CLI's @beff/aula is ${cli}, but the project has @beff/aula 0.0.0-mismatch`,
      );
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  test(
    "aula check stops on a mismatch, and passes the version gate on a match",
    { timeout: 60_000 },
    async () => {
      const cli = cliAulaVersion(fsCapability);
      const bad = await projectWithAula("0.0.0-mismatch");
      try {
        const failed = await runAula("check", bad);
        expect(failed.code).toBe(1);
        expect(failed.err).toContain(`the CLI's @beff/aula is ${cli}, but the project has @beff/aula 0.0.0-mismatch`);
        expect(failed.err).toContain("align the versions");
      } finally {
        await fs.rm(bad, { recursive: true, force: true });
      }
      const ok = await runAula("check", path.join(ROOT, "examples/first-video"));
      expect(ok.err).not.toContain("align the versions");
      expect(ok.code).toBe(0);
    },
  );

  test(
    "aula web stops on a mismatch, and passes the version gate on a match",
    { timeout: 60_000 },
    async () => {
      const cli = cliAulaVersion(fsCapability);
      const bad = await projectWithAula("0.0.0-mismatch");
      try {
        const failed = await runAula("web", bad);
        expect(failed.code).toBe(1);
        expect(failed.err).toContain(`the CLI's @beff/aula is ${cli}, but the project has @beff/aula 0.0.0-mismatch`);
        expect(failed.err).toContain("align the versions");
      } finally {
        await fs.rm(bad, { recursive: true, force: true });
      }
      const ok = await runAula("web", path.join(ROOT, "examples/first-video"));
      // Matching: the server starts (or is stopped after the URL); the version gate did not fail.
      expect(ok.err).not.toContain("align the versions");
      expect(ok.code === 0 || ok.code === null).toBe(true);
    },
  );
});
