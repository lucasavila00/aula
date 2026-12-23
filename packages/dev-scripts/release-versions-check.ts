// `node packages/dev-scripts/release-versions-check.ts before|after <tag>`: checks the version of a release
// in npm, GitHub and ghcr.io (release-versions.ts). It only reads, with the token GH_TOKEN, and it needs no
// `pnpm install`. publish.yml runs `before` first (release-check.sh) and `after` last. The checkout is the
// commit of the tag.
import { execFileSync } from "node:child_process";
import process from "node:process";
import { setTimeout } from "node:timers/promises";

import { type Answer, releaseDifferences, releaseProblems } from "./release-versions.ts";

/** npm and GitHub can take some minutes to show a release. */
const TRIES = 15;
const WAIT_MS = 30_000;

const [when, tag = ""] = process.argv.slice(2);
const token = process.env["GH_TOKEN"];
if ((when !== "before" && when !== "after") || !/^v\d/.test(tag) || token == null || token === "") {
  throw new Error("usage: GH_TOKEN=<token> node release-versions-check.ts before|after v<version>");
}
const version = tag.slice(1);

/** The headers that each server needs. ghcr.io takes the token in base64. */
const headers: Record<string, Record<string, string>> = {
  "api.github.com": { Authorization: `Bearer ${token}` },
  "ghcr.io": {
    Authorization: `Bearer ${Buffer.from(token).toString("base64")}`,
    Accept: [
      "application/vnd.oci.image.index.v1+json",
      "application/vnd.oci.image.manifest.v1+json",
      "application/vnd.docker.distribution.manifest.list.v2+json",
      "application/vnd.docker.distribution.manifest.v2+json",
    ].join(", "),
  },
};

async function get(url: string): Promise<Answer> {
  const answer = await fetch(url, { headers: headers[new URL(url).host] ?? {}, signal: AbortSignal.timeout(30_000) });
  return { status: answer.status, body: await answer.text() };
}

let problems: string[];
if (when === "before") {
  problems = await releaseProblems(get, version);
} else {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  problems = await releaseDifferences(get, version, commit);
  for (let tries = 1; problems.length > 0 && tries < TRIES; tries++) {
    console.log(`${String(problems.length)} differences: trying again in ${String(WAIT_MS / 1000)} s`);
    await setTimeout(WAIT_MS);
    problems = await releaseDifferences(get, version, commit);
  }
}
for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exit(1);
console.log(when === "before" ? `${version} is new in each place` : `each place has ${version}`);
