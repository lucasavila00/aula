---
"@beff/aula-cli": patch
---

A prebuilt video that a person opens again in a private window of Chrome plays, and no longer stops on the error screen "the answer has not the … bytes of the file".

The requests for the parts of a sound do not use the HTTP cache of the browser. Chromium could end the answer of a part too soon when its cache in memory had another part of the same file. A person who opens the video again downloads the sound again: about 2.9 MB for each minute.
