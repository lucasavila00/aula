// The rules of `--language` and `--video` of `aula tokens` are the engine's (`tokens-language`):
// every tag of the catalog, no tag with `--video`, and a language when there is no `--video`.
import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";
import { getEngine, planned } from "aula-engine";

/** The root bag of a test. */
const tested = await pageEngine();

const tokensLanguage = (language: string | null | undefined, video: string | null | undefined) =>
  planned(tested, () => getEngine(tested).engine.tokensLanguage(language, video));

test("a --language with --video is an argument error naming the tag", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const language of ["en", "pt-BR", "es"]) {
    expect(() => tokensLanguage(language, "talk")).toThrow(
      expect.objectContaining({
        diagnostics: [
          expect.objectContaining({
            code: "wrong-argument",
            message: `aula tokens --language ${language} takes no --video`,
          }),
        ],
      }),
    );
    expect(tokensLanguage(language, undefined)).toBe(language === "en" ? "en" : language === "pt-BR" ? "pt-br" : "es");
    expect(tokensLanguage(undefined, "talk")).toBeUndefined();
  }
});

// The refusal is the one rule: an undeclared tag is refused with the catalog's tags.
test("an undeclared tag is refused with the catalog's tags", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() => tokensLanguage("fr", "talk")).toThrow(
    expect.objectContaining({
      diagnostics: [
        expect.objectContaining({
          code: "wrong-argument",
          message: "--language fr must be one of en, pt-BR, es",
          hint: "run `aula tokens --help`",
        }),
      ],
    }),
  );
});

test("with no --video, --language is needed: no language is the default", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() => tokensLanguage(undefined, undefined)).toThrow(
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
