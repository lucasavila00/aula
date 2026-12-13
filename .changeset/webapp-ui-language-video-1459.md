---
"@beff/aula-video": minor
---

The `ui-catalog/` i18n library (#1459): one string catalog per language of the web app (the English catalog defines the key set, each other catalog is typed against it), the one `uiStrings(language)` resolver (exact → base subtag → English, a missing key or plural form falling back to the English text), and `fill`/`plural` ( `{param}` templates and `Intl.PluralRules` of the resolved locale). Pure data in, strings out: the browser app and the Node-side page generation resolve the same catalogs the same way. To add a language: one catalog module and one registry entry.
