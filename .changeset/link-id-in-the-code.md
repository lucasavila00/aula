---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The link of a published video comes from the code: `AulaVideo` has the field `linkId`, 22 random characters. On aula-cloud, `/v/<link id>` and `/embed/<link id>` open the published video with this `linkId`.

- When `aula.json` has `cloud`, `aula check` requires the field. The fix has a new value to copy. A wrong form, and two videos with one `linkId`, are errors too.
- The link stays the same when the `id`, the title or the folder of the video changes. A video with a new `linkId` has a new link, and the old link opens nothing. The page of a draft says when it changes a link.
- The first project that publishes a `linkId` owns it. Publish refuses the `linkId` of another project, for example in a copy of a repository.
- The table `link_ids` replaces `video_keys`: start aula-cloud with a new database.
