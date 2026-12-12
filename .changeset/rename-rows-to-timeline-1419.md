---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Rename a chapter's `rows` to `timeline` (#1419): `AulaChapter({ rows })` is now `AulaChapter({ timeline })`, with no alias for the old name — a chapter that gives `rows` is an error (`AulaChapter: a chapter has no field rows`), so rename the field in each chapter module. The type `Row` is now `TimelineItem` (`SayRow` is `SayTimelineItem`), the items of a chapter in time order are its timeline, and `aula timeline --json` gives each chapter's `items` instead of `rows`. Finding and error messages say item and timeline instead of row.
