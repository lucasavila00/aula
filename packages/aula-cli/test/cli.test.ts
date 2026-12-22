import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

import { AULA } from "./program.ts";

describe("aula CLI", () => {
  test(
    "--repository from another folder: the sources of a paragraph are paths from the repository, not from the working directory",
    { timeout: 60_000, tags: "program" },
    async () => {
      // The sources of the bank fixture are paths from fixtures/; the command runs at the top of the checkout.
      const argv = ["check", "1", "--video", "bank-funding-and-solvency", "--json"];
      const ran = spawnSync(AULA, [...argv, "--repository", "fixtures"], {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        encoding: "utf8",
      });
      expect(ran.stdout).toContain('"findings"');
      expect(ran.stdout).not.toContain("method-missing-source");
      // A source checkout has no out-of-date line (#1651).
      expect(ran.stderr).not.toContain("out of date");
    },
  );

  test(
    "another version of @beff/aula stops each command with version-mismatch; --version still prints",
    { timeout: 60_000, tags: "program" },
    async () => {
      await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-mismatch-"));
      const folder = path.join(temp.path, "node_modules", "@beff", "aula");
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({ name: "@beff/aula", version: "0.0.1" }));
      const tokens = spawnSync(AULA, ["tokens", "--language", "en"], {
        cwd: temp.path,
        encoding: "utf8",
        input: "",
      });
      expect(tokens.status).toBe(1);
      expect(tokens.stdout).toBe("");
      expect(tokens.stderr).toContain("error[version-mismatch]");
      expect(tokens.stderr).toContain("@beff/aula 0.0.1");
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
    { timeout: 60_000, tags: "program" },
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
