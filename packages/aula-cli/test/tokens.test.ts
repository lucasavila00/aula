// `--language <tag>` reads no video lexicon, for every tag the flag takes, and with no folder it
// is needed: no language is the default.
import { expect, test } from "vitest";

import { getCatalogMemoized } from "aula-engine";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

import { languageOption, refuseLanguageVideo, requiredLanguage } from "../src/tokens.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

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

test("with no --video, --language is needed: no language is the default", async () => {
  await using run = await videoRun(tested);
  const catalog = await getCatalogMemoized(tested);
  const tags = [
    ["en", "en"],
    ["pt-BR", "pt-br"],
    ["es", "es"],
  ] as const;
  for (const [tag, language] of tags) {
    expect(requiredLanguage(catalog, languageOption(catalog, tag))).toBe(language);
  }
  expect(() => requiredLanguage(catalog, languageOption(catalog, undefined))).toThrow(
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

test("a --language that is not a tag of the catalog is an argument error", async () => {
  await using run = await videoRun(tested);
  const catalog = await getCatalogMemoized(tested);
  expect(() => languageOption(catalog, "fr")).toThrow(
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
