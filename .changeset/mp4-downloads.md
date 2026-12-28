---
"@beff/aula-cli": patch
---

**Before:** aula-cloud made no file of a video. An agent exported the video on a computer and gave the file to the person.

**Now:** aula-cloud makes the MP4 file. An agent asks for it with the MCP tool `export`, gets the link with the tool `download`, and a person downloads it for 7 days on the new tab **Downloads** of the project.

- The options are the voice, the height (720 or 1080), the frames a second (30 or 60) and the captions. aula-cloud does not export 4K.
- The run of a download waits in the queue with those of the builds, and takes one place of `limits.buildsAtOnce`.
- **Activity** has each request and each download on that tab.
- The image of the git + build server has `ffmpeg`, a separate program with the license GPL 3.
- To delete the old files, give the bucket the lifecycle rule for `downloads/` of the page "Install aula-cloud with Docker".

A database table changed: start the server with no data.
