// The process that the aula program keeps open between commands, and what is the same in each process.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { aula, NO_PROGRAMS, repositoryIn, said, temporary } from "./run.ts";

test("aula daemon says that no daemon runs", { tags: ["program"] }, async () => {
  await using temp = await temporary();
  const run = (...args: string[]) =>
    aula(["daemon", ...args], {
      cwd: temp.at("."),
      out: temp.at("out"),
      input: "",
      env: { ...NO_PROGRAMS, XDG_RUNTIME_DIR: temp.at(".") },
    });
  const status = said(await run("status")).replace(/^build [0-9a-f]{32,}$/m, "build <id>");
  expect(status.replace(/^typescript [\d.]+$/m, "typescript <version>")).toBe(`build <id>
typescript <version>
no aula daemon runs for this build
exit 1
`);
  expect(said(await run("stop"))).toBe("no aula daemon runs for this build\nexit 0\n");
  expect(said(await run("nothing"))).toBe("error: aula daemon takes status or stop\nexit 1\n");
});

test("the code of a video has one time zone and one language", { tags: ["program"] }, async () => {
  await using temp = await temporary();
  const cwd = await repositoryIn(temp.at("repository"), "good");
  const code = `
const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
console.log(["here", new Date(0).getHours(), timeZone, locale].join(" "));
`;
  await fs.appendFile(path.join(cwd, "index.ts"), code);
  const env = { ...NO_PROGRAMS, TZ: "America/Sao_Paulo", LC_ALL: "pt_BR.UTF-8" };
  const { stdout } = await aula(["check"], { cwd, out: temp.at("out"), input: "", env });
  expect(stdout).toContain("here 0 UTC en-US\n");
});
