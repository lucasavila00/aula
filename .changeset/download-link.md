---
"@beff/aula-cli": patch
---

**Before:** the MCP tool `export` of aula-cloud gave the link of the page **Downloads**. The person opened the web app and signed in to download the MP4 file.

**Now:** it gives a link that downloads the file, `<app>/download/<token>`. The agent gives it to the person in the chat, and the person does not sign in. The link works for 15 minutes. For a new link, the agent calls `export` again with the id of the file.
