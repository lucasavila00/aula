---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The web app's own text now follows the `language` of the root's `aula.json` (#1459): a `"pt-BR"` root shows the player controls and loading waits, the settings menu and its dialogs, the side column and the slides, the splash, and the error and stale-page screens in Brazilian Portuguese (visible text, `aria-label`s and tooltips alike), and an `"en"` root shows the English text exactly as before. The strings live in one catalog per language (`ui-catalog/` of `@beff/aula-video`, the English catalog defining the key set), resolved by the one `uiStrings` entry point with an exact → base subtag → English fallback, so an unregistered language or a missing key shows English; interpolations are `{param}` templates and plurals use `Intl.PluralRules`. Adding a language is one catalog module and one registry entry. The descriptions of the voices, the bug report and messages code throws keep their English text.
