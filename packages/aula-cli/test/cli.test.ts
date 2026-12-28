import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

import { AULA } from "./program.ts";
import { aulaJson } from "./aula-json.ts";
import { aula, NO_PROGRAMS } from "./program/run.ts";
import { ONE, CHAPTER, ONE_CHAPTER, videoModule, writtenProject } from "./program/written.ts";

describe("aula CLI", () => {
  test(
    "--project from another folder: the sources of a paragraph are paths from the project, not from the working directory",
    { timeout: 10_000, tags: "program" },
    async () => {
      await using written = await writtenProject({
        "aula.json": aulaJson(ONE, {}),
        "theme.ts": 'export { method as default } from "@beff/aula-method";\n',
        "index.ts": videoModule("one", ONE_CHAPTER),
        "chapter.ts": CHAPTER.replace(
          "    paragraph({}, {}),",
          '    paragraph`a square`({ sources: ["notes.md", "project/notes.md"] }),',
        )
          .replace("paragraph, say, show }", "say, show }")
          .replace("import {", 'import { paragraph } from "@beff/aula-method";\nimport {'),
        "notes.md": "# Notes\n",
      });
      const args = ["check", "--json", "--project", "project"];
      const ran = await aula(args, { cwd: written.at(), out: written.out, input: "", env: NO_PROGRAMS });
      const { findings }: { findings: { code: string; message: string }[] } = JSON.parse(ran.stdout);
      expect(findings.filter((one) => one.code === "method-missing-source")).toMatchObject([
        { message: expect.stringContaining('"project/notes.md"') },
      ]);
      // A source checkout has no out-of-date line (#1651).
      expect(ran.stderr).not.toContain("out of date");
    },
  );

  test(
    "another version of @beff/aula stops each command with version-mismatch; --version still prints",
    { timeout: 10_000, tags: "program" },
    async () => {
      await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-mismatch-"));
      const folder = path.join(temp.path, "node_modules", "@beff", "aula");
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({ name: "@beff/aula", version: "0.0.1" }));
      const stopped = spawnSync(AULA, ["check"], { cwd: temp.path, encoding: "utf8" });
      expect(stopped.status).toBe(1);
      expect(stopped.stdout).toBe("");
      expect(stopped.stderr).toContain("error[version-mismatch]");
      expect(stopped.stderr).toContain("@beff/aula 0.0.1");
      // With --json, the error is the finding of one JSON object on stdout.
      const checked = spawnSync(AULA, ["check", "--json"], { cwd: temp.path, encoding: "utf8" });
      expect(checked.status).toBe(1);
      expect(checked.stderr).not.toContain("error[version-mismatch]");
      const parsed: unknown = JSON.parse(checked.stdout);
      expect(parsed).toMatchObject({
        errors: 1,
        findings: [{ code: "version-mismatch", message: expect.stringContaining("@beff/aula 0.0.1") }],
      });
      const version = spawnSync(AULA, ["--version"], { cwd: temp.path, encoding: "utf8" });
      expect(version.status).toBe(0);
      expect(version.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    },
  );

  test(
    "a closed output pipe does not stop a command: it runs to the end, with no error",
    { timeout: 10_000, tags: "program" },
    async () => {
      // As `aula timeline --video first-video | head -0` in fixtures: the reader closes stdout before the first line.
      const child = spawn(AULA, ["timeline", "--video", "first-video"], {
        cwd: fileURLToPath(new URL("../../../fixtures", import.meta.url)),
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.destroy();
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      const code = await new Promise<number | null | undefined>((resolve) => child.on("close", resolve));
      expect(stderr).not.toContain("EPIPE");
      expect(code).toBe(0);
    },
  );
});
