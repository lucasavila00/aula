// The headers that the guard of /git/<repository>.git forwards to Artifacts: the Authorization
// header carries the token of remote (`Bearer <token>` from http.extraHeader) or the token of a
// git URL (`Basic`).

import { expect, test } from "vitest";

import { artifactHeaders } from "../src/guard.ts";

test("the guard forwards the Authorization header of git, Bearer or Basic", () => {
  const bearer = artifactHeaders(
    new Request("https://videos.example.com/git/finance.git/info/refs?service=git-upload-pack", {
      headers: {
        Authorization: "Bearer art_v2_x_secret?expires=4000000000",
        "Git-Protocol": "version=2",
        Cookie: "aula-session=not-for-artifacts",
      },
    }),
  );
  expect(bearer.get("authorization")).toBe("Bearer art_v2_x_secret?expires=4000000000");
  expect(bearer.get("git-protocol")).toBe("version=2");
  expect(bearer.get("cookie")).toBeNull();

  const basic = artifactHeaders(
    new Request("https://videos.example.com/git/finance.git/info/refs?service=git-upload-pack", {
      headers: { Authorization: `Basic ${btoa("x:art_v2_x_secret")}` },
    }),
  );
  expect(basic.get("authorization")).toBe(`Basic ${btoa("x:art_v2_x_secret")}`);
});
