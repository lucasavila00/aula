// `--language <tag>` reads no video lexicon, for every tag the flag takes, and with no folder it
// is needed: no language is the default.
import { expect, test } from "vitest";

import { refuseLanguageVideo, requiredLanguage } from "../src/tokens.ts";

test("a --language with --video is an argument error naming the tag", () => {
  for (const language of ["en", "pt-BR", "es"]) {
    expect(() => refuseLanguageVideo("talk", language)).toThrow(
      expect.objectContaining({
        diagnostics: [
          expect.objectContaining({
            code: "wrong-argument",
            message: `aula tokens --language ${language} takes no --video`,
          }),
        ],
      }),
    );
    refuseLanguageVideo(undefined, language);
    refuseLanguageVideo("talk", undefined);
  }
});

// The refusal is the one generic guard: a tag with no branch of its own is refused the same way.
test("an undeclared tag is refused the same way, with no branch of its own", () => {
  expect(() => refuseLanguageVideo("talk", "fr")).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "aula tokens --language fr takes no --video",
        }),
      ],
    }),
  );
});

test("with no --video, --language is needed: no language is the default", () => {
  for (const language of ["en", "pt-BR", "es"]) expect(requiredLanguage(language)).toBe(language);
  expect(() => requiredLanguage(undefined)).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "aula tokens needs --language <language> (en, pt-BR, es) or --video <id>",
          hint: "run `aula tokens --help`",
        }),
      ],
    }),
  );
});
