// `--language <tag>` reads no video lexicon, for every tag the flag takes, and with no folder it
// is needed: no language is the default.
import { expect, test } from "vitest";

import { refuseLanguageFolder, requiredLanguage } from "../src/tokens.ts";

test("a --language with a folder is an argument error naming the tag", () => {
  for (const language of ["en", "pt-BR", "es"]) {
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

test("with no folder, --language is needed: no language is the default", () => {
  for (const language of ["en", "pt-BR", "es"]) expect(requiredLanguage(language)).toBe(language);
  expect(() => requiredLanguage(undefined)).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "aula tokens needs --language <language> (en, pt-BR, es) or the folder of a video",
          hint: "run `aula tokens --help`",
        }),
      ],
    }),
  );
});
