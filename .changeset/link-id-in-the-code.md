---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The link of a published video comes from `aula.json`: each video there has the field `linkId`, 22 random characters. On aula-cloud, `/v/<link id>` and `/embed/<link id>` open the published video with this `linkId`.

- When `aula.json` has `cloud`, `aula check` requires the field. The fix has a new value to copy. A wrong form, and two videos with one `linkId`, are errors too.
- The link stays the same when the `id`, the title or the folder of the video changes. A video with a new `linkId` has a new link, and the old link opens nothing. The page of a draft says when it changes a link.
- The first project with a build that passed owns its `linkId`s, also when nobody publishes it. A build with the `linkId` of another project fails, for example the first build of a copied project. Its error gives a new one for each video.
- The table `link_ids` replaces `video_keys`: start aula-cloud with a new database.
