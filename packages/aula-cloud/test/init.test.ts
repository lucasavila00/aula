import { mkdir, mkdtempDisposable, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

import { expect, test } from "vitest";

import { init } from "../src/init.ts";

test("init writes only package.json with one exact version, .env and .gitignore", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-"));
  const out = join(temp.path, "videos-app");
  await init({ mkdir, writeFile }, out, "0.36.0", "pt-BR", "s3cret");
  expect((await readdir(out)).toSorted()).toEqual([".env", ".gitignore", "package.json"]);
  expect(JSON.parse(await readFile(join(out, "package.json"), "utf8"))).toEqual({
    name: "videos-app",
    private: true,
    dependencies: { "@beff/aula-cloud": "0.36.0" },
  });
  expect(parseEnv(await readFile(join(out, ".env"), "utf8"))).toEqual({
    APP_URL: "https://videos.example.com",
    MEDIA_URL: "https://media.example.com",
    OIDC_ISSUER: "https://keycloak.example.com/realms/videos",
    OIDC_CLIENT_ID: "aula-cloud",
    OIDC_CLIENT_SECRET: "",
    AULA_LANGUAGE: "pt-BR",
    VISIBILITY: "private",
    UPLOAD_SECRET: "s3cret",
    CLOUDFLARE_ACCOUNT_ID: "",
    CLOUDFLARE_API_TOKEN: "",
  });
  expect(await readFile(join(out, ".gitignore"), "utf8")).toBe("node_modules/\n.env\n.aula-cloud/\n");
});
