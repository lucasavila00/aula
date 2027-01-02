import { FileError } from "aula-ui/crash";
import { expect, test } from "vitest";

import { fileBytes } from "../src/player-file.ts";

const URL_OF_FILE = "https://videos.example/a.gz";

test("a file that does not load is a FileError with its status, and not with the text of the answer", async () => {
  const expired = () => Promise.resolve(new Response("expired", { status: 403 }));
  const error = fileBytes(URL_OF_FILE, expired);
  await expect(error).rejects.toBeInstanceOf(FileError);
  await expect(error).rejects.toMatchObject({ url: URL_OF_FILE, cause: { message: "HTTP 403" } });
});

test("a file gives its bytes", async () => {
  const file = () => Promise.resolve(new Response(new Uint8Array([1, 2])));
  expect(await fileBytes(URL_OF_FILE, file)).toEqual(new Uint8Array([1, 2]));
});
