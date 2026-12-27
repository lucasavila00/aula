---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The limits of the folders of the asset cache are settings, and the settings file of aula-cloud has no built-in values.

**Before:** the size of each folder, and the days that an unused file stays in it, were fixed numbers in aula. aula-cloud also had fixed URLs for aula's CDN and for npm.

**Now:** on a computer, a person can give other limits in `~/.config/aula/config.jsonc`. Without this file, the numbers of aula count. In aula-cloud, `cache`, `cdnUrl` and `npmRegistryUrl` are required in `aula-cloud.jsonc`: a server does not start without them.
