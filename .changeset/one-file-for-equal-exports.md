---
"@beff/aula-cli": patch
---

**Before:** each call of the MCP tool `export` with a video made a new MP4 file, also when aula-cloud had the same one.

**Now:** aula-cloud keeps a hash of all that decides the file: the scenes, the sounds and the clips of the video, the voice, the height, the frames a second and the captions. When the same file is there, `export` gives its link at once. When it waits or runs, `export` gives its state. A new commit that does not change the video also gets the file that is there.

A database table changed: start the server with no data.
