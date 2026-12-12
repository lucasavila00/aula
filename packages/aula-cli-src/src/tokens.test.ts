// `--language pt-BR` reads no video lexicon.
import { expect, test } from "vitest";

import { refusePortugueseFolder } from "./tokens.ts";

test("pt-BR with a folder is an argument error", () => {
  expect(() => refusePortugueseFolder("video", "pt-BR")).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "aula tokens --language pt-BR takes no folder",
        }),
      ],
    }),
  );
  refusePortugueseFolder(undefined, "pt-BR");
  refusePortugueseFolder("video", undefined);
});
