// `--language pt-BR` and `--language es-419` read no video lexicon.
import { expect, test } from "vitest";

import { refusePortugueseFolder, refuseSpanishFolder } from "./tokens.ts";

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

test("es-419 with a folder is an argument error", () => {
  expect(() => refuseSpanishFolder("video", "es-419")).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "aula tokens --language es-419 takes no folder",
        }),
      ],
    }),
  );
  refuseSpanishFolder(undefined, "es-419");
  refuseSpanishFolder("video", undefined);
});
