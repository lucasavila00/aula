// `--language <tag>` reads no video lexicon, for every tag the flag takes.
import { expect, test } from "vitest";

import { refuseLanguageFolder } from "../src/tokens.ts";

test("a --language with a folder is an argument error naming the tag", () => {
  for (const language of ["pt-BR", "es-419"]) {
    expect(() => refuseLanguageFolder("video", language)).toThrow(
      expect.objectContaining({
        diagnostics: [
          expect.objectContaining({
            code: "wrong-argument",
            message: `aula tokens --language ${language} takes no folder`,
          }),
        ],
      }),
    );
    refuseLanguageFolder(undefined, language);
    refuseLanguageFolder("video", undefined);
  }
});

// The refusal is the one generic guard: a tag with no branch of its own is refused the same way.
test("an undeclared tag is refused the same way, with no branch of its own", () => {
  expect(() => refuseLanguageFolder("video", "fr")).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "aula tokens --language fr takes no folder",
        }),
      ],
    }),
  );
});
