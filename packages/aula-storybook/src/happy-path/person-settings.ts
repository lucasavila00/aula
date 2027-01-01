// The page Settings of the person of the happy path.
import type { PersonSettingsProps } from "aula-cloud-client/contract";
import { homePage } from "./data.ts";

export const personSettings: PersonSettingsProps = {
  bar: { ...homePage.bar, up: null, rights: [] },
  head: { title: "Settings · aula-cloud", description: null },
  language: "en",
  codeMode: false,
};
