---
"@beff/aula": patch
"@beff/aula-cli": patch
---

No page assumes English any more (#1459 follow-up): the `language` of a root's `aula.json` is required declared data end to end — `aula site`/`aula web` always write it into the page's hosts element, `Parsers.Hosts` requires it (a page whose hosts lack a `language`, or give one outside `"en" | "pt-BR" | "es-419"`, fails at load with the one Beff-failures error instead of silently showing English), and the app, the splash generation and every helper take the declared language as a required argument. A language with no catalog (today `"es-419"`) still shows the English reference catalog by the i18n resolver's fallback; that fallback is the catalog mechanics, not a page-language assumption. Sites and pages built by this version declare their language explicitly and behave as before.
