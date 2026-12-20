// `node packages/dev-scripts/cloud-fixtures.ts <name>=<path>...`: saves the props of pages of a live
// aula-cloud install as the Storybook fixtures of the draft and version pages
// (packages/aula-storybook/src/cloud/real/<name>.json). For example:
//
//   AULA_CLOUD_URL=https://videos.example.com AULA_CLOUD_COOKIE='<the Cookie header of a signed-in tab>' \
//     node packages/dev-scripts/cloud-fixtures.ts draft-passed=/projects/test123/drafts/lucas-aula-0-43-0-1220
//
// It gets each page as an Inertia visit (the header X-Inertia), so the install answers with the
// page JSON, and writes its props. It never prints the cookie, and it refuses to write a file that
// holds the cookie or a media grant. The stories read the files by their names.
import { writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../aula-storybook/src/cloud/real/", import.meta.url));

const base = process.env["AULA_CLOUD_URL"];
const cookie = process.env["AULA_CLOUD_COOKIE"];
if (base == null || base === "" || cookie == null || cookie === "") {
  throw new Error(
    "set AULA_CLOUD_URL (the origin of the install) and AULA_CLOUD_COOKIE (the Cookie header of a tab that is signed in)",
  );
}
const pages = process.argv.slice(2).map((arg) => {
  const at = arg.indexOf("=");
  if (at < 1 || !/^[a-z0-9-]+$/.test(arg.slice(0, at)) || !arg.slice(at + 1).startsWith("/")) {
    throw new Error(`give each page as <name>=<path>, for example draft-passed=/projects/x/drafts/y: not ${arg}`);
  }
  return { name: arg.slice(0, at), path: arg.slice(at + 1) };
});
if (pages.length === 0) throw new Error("give one <name>=<path> or more");

for (const { name, path } of pages) {
  const answer = await fetch(new URL(path, base), {
    headers: { "X-Inertia": "true", Accept: "application/json", Cookie: cookie },
    redirect: "manual",
  });
  if (answer.status !== 200 || answer.headers.get("X-Inertia") !== "true") {
    throw new Error(`${path}: HTTP ${String(answer.status)} and no page JSON. Sign in again and copy a new cookie.`);
  }
  const props: unknown = Reflect.get(Object(await answer.json()), "props");
  const text = `${JSON.stringify(props, null, 2)}\n`;
  const secrets = cookie.split(";").map((part) => part.slice(part.indexOf("=") + 1).trim());
  if (secrets.some((secret) => secret.length >= 8 && text.includes(secret)) || text.includes("grant=")) {
    throw new Error(`${path}: the props hold the cookie or a media grant; nothing written`);
  }
  writeFileSync(`${OUT}${name}.json`, text);
  console.log(`${name}.json: ${path}`);
}
