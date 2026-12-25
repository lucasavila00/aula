---
"@beff/aula-cli": minor
---

In aula-cloud, a published video has one link, `/v/<key>`, for each visibility of its project: the app and **Share** show the same link. A signed-in person gets the page of the app there, with the comments. A person with no sign-in gets the public page, or the sign-in when the project is private. The sign-in is the same for a private video and for a link that does not exist.

- The video of a commit is at `/projects/<address>/commit/<commit>/videos/<video>`.
- The MCP tool `list` gives the id of each video before its link.
- The MCP tool `write_comment` takes the `link` of the video in place of `address` and `video`.
