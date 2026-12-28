---
"@beff/aula-cli": patch
---

An aula-cloud install can use two or more speech servers at the same time, so it can move from one provider of voices to another one video by video.

**Before:** the setting `speechServerUrl` had the URL of one speech server.

**Now:** the setting `speechServers` in `aula-cloud-git-build.jsonc` replaces it, with a name and a URL for each server: `"speechServers": { "phonon": "http://phonon-native-en:8080" }`. The tool `voices`, a build and a narration URL see one list with all the voices. An error of a speech server has its name.
